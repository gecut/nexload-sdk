# API Contract

## `@nexload-sdk/payload-revalidate` (`.`)

Runtime: Node.js (`^22.23.5 || ^24.22.3 || >=26.13.1`), ESM only, `payload >=3.95.0 <4.0.0`. Never imports `next` or `next/*`.

```ts
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionSlug,
  DataFromCollectionSlug,
  DataFromGlobalSlug,
  GlobalAfterChangeHook,
  GlobalSlug,
  PayloadRequest,
  TypedLocale,
} from "payload";
import type { Logger } from "@nexload-sdk/logger";

export type PathTarget = string | { path: string; type?: "layout" | "page" };
export type WirePath = { path: string; type?: "layout" | "page" };
export type Targets = { tags?: string[]; paths?: PathTarget[] };
export type WireBatch = { tags: string[]; paths: WirePath[] };

export type Ctx<D> = {
  doc: D;
  previousDoc?: D;
  locale: TypedLocale | null;
  locales: TypedLocale[];
  operation: "create" | "update" | "delete";
  req: PayloadRequest;
};

export type Rules<D> = {
  tags?: string[] | ((ctx: Ctx<D>) => string[]);
  paths?: PathTarget[] | ((ctx: Ctx<D>) => PathTarget[]);
  isPublic?: (doc: D) => boolean;
};

export type RevalidatorOptions = {
  url: string | undefined;
  secret?: string;
  enabled?: boolean;
  logger?: Logger;
  endpoint?: string;
  timeoutMs?: number;
  retries?: number;
};

export type Revalidator = {
  hooks<S extends CollectionSlug>(
    slug: S,
    rules: Rules<DataFromCollectionSlug<S>>,
  ): {
    afterChange: CollectionAfterChangeHook[];
    afterDelete: CollectionAfterDeleteHook[];
  };
  globalHooks<S extends GlobalSlug>(
    slug: S,
    rules: Rules<DataFromGlobalSlug<S>>,
  ): {
    afterChange: GlobalAfterChangeHook[];
  };
  send(targets: Targets): Promise<void>;
  flush(): Promise<void>;
};

export const REVALIDATE_ENDPOINT = "/api/revalidate";
export const MAX_TARGETS = 50;
export const MAX_BODY_BYTES = 8192;
export const TIMESTAMP_WINDOW_SECONDS = 60;
export const TIMESTAMP_HEADER = "x-revalidate-timestamp";
export const SIGNATURE_HEADER = "x-revalidate-signature";

export function createRevalidator(options: RevalidatorOptions): Revalidator;

export function signRevalidateRequest(input: {
  body: string;
  secret: string;
  timestamp?: number;
}): { timestamp: string; signature: string };

export function verifyRevalidateRequest(input: {
  body: string;
  timestamp: string | null;
  signature: string | null;
  secret: string | readonly string[];
  now?: number;
}): boolean;
```

### `RevalidatorOptions` Defaults & Validation

| Option | Type | Default | Validation / Behavior |
| --- | --- | --- | --- |
| `url` | `string \| undefined` | — | Required non-empty trimmed string when `enabled !== false`; else throws `TypeError("payload-revalidate: url is required")`. Trailing slashes stripped. |
| `secret` | `string` | `undefined` | Optional on sender: when `enabled !== false` and truthy, signs requests with `x-revalidate-signature`; a missing or empty value silently sends unsigned requests that a signed receiver rejects with `401` (hooks only log the failure). In signed mode, read `WEB_REVALIDATION_SECRET` and fail fast at startup when missing or empty before passing the defined string. Leave `secret` out only when the receiver uses `allowUnsigned: true`. |
| `enabled` | `boolean` | `true` | When `false`, logs `debug` (`revalidate.client.disabled`) and returns no-op hooks/`send`/`flush` without validating `url`, `timeoutMs`, or `retries`. |
| `logger` | `Logger` | `@nexload-sdk/logger` | Creates child `{ module: "payload-revalidate" }`. |
| `endpoint` | `string` | `"/api/revalidate"` (`REVALIDATE_ENDPOINT`) | Normalized with leading `/`; appended to `url`. |
| `timeoutMs` | `number` | `3000` | Finite number `> 0` (`AbortSignal.timeout`), else throws `TypeError("payload-revalidate: timeoutMs must be a finite number > 0")`. |
| `retries` | `number` | `2` | Integer `>= 0` (up to `1 + retries` = 3 attempts), else throws `TypeError("payload-revalidate: retries must be a finite integer >= 0")`. |

### Sender Runtime Semantics

- **Retry policy:** Retries on HTTP `408`, `429`, `>= 500`, network errors, and aborts. Does not follow redirects (`redirect: "manual"`). Backoff: `200 * 2 ** (attempt - 1) + Math.floor(Math.random() * 101)` ms.
- **Hook gating & safety:** When `enabled: false`, hooks, `send()`, and `flush()` are immediate no-ops. Otherwise, hooks return immediately if `req.context.skipRevalidate === true` or `collection.slug !== slug` (`global.slug !== slug`). Errors inside hooks are caught and logged as `revalidate.hook.failed`; hooks never throw or await HTTP.
- **Visibility (`defaultIsPublic`):** `doc.deletedAt == null && doc._status !== "draft"`.
  - Delete: `[doc]` if `isPublic(doc)` else `[]`.
  - Non-string `_status` (for example, collections without drafts, or `localizeStatus: true` when `locale === "all"`): `resolveSnapshots` checks only `isPublic(doc)` and normalized `previousDoc` (`isPublic(previousDoc)`), and does **not** run `readMain` or `readPublishedVersions` (`findVersions` / `findGlobalVersions`) version recovery.
  - Draft save (`_status === "draft"`): returns `[]` when `previousDoc` is absent/empty; otherwise checks main doc (`findOne`/`findGlobal`); if main `_status === "published"`, returns `[]`; else recovers prior published version via `previousDoc` or `findVersions`/`findGlobalVersions` (`limit: 2`, `versions[0]`).
  - Publish / public update: includes `doc` if public; if `previousDoc` was `"draft"`, recovers prior published version at `versions[1]`.
  - `localizeStatus: true`: `_status` reaches the hooks as a string for a normal single-locale request (localized fields are flattened) and as a per-locale map when the request locale is `"all"`. A custom `isPublic` must handle both shapes (string: compare to `"published"`; map: check the locale(s) you care about). Snapshot resolution and published-version recovery are not guaranteed to be correct for `localizeStatus` collections in v1, and stable or `id`-based tags alone do not fix this because when no snapshot is public the hook emits no targets. After unpublishing or publishing a renamed draft in such a collection, call `await revalidator.send({ tags, paths })` with the old targets only after the transaction that owns the write has committed (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you passed a `req` opened with `initTransaction`); if your code runs inside someone else's transaction (such as a hook or a job step sharing `req`), do not call `send()` there at all, because it posts before commit and throws on failure.
- **Locale context (`Ctx<D>`):** When `req.payload.config.localization` is unset, `locale: null` and `locales: []`. Otherwise `locales = loc.localeCodes` and `locale = req.locale ?? loc.defaultLocale` (`"all"` passed through as-is).
- **Target validation & chunking:**
  - Tags must match `/^[\p{L}\p{M}\p{N}_\-.:/]{1,256}$/u`.
  - Paths accept `string` or `{ path: string; type?: "layout" | "page" }`, must start with `"/"`, percent-encode raw UTF-8 without double-encoding valid `%XX`, reject lone surrogates, and match `/^\/[A-Za-z0-9\-._~%!$&'()*+,;=:@/[\]]*$/` within `1..1024` chars.
  - Deduplicates preserving first-seen order (`paths` keyed by `${type ?? ""}|${path}`).
  - When `enabled !== false`, hooks drop invalid targets with `revalidate.target.dropped` (`warn`) and `send()` rejects with `TypeError("payload-revalidate: invalid targets: ...")` (when `enabled: false`, both are no-ops).
  - Chunks batches so `tags.length + paths.length <= 50` (`MAX_TARGETS`) and UTF-8 JSON `<= 8192` bytes (`MAX_BODY_BYTES`).
- **Transaction batching & `flush()`:** When `enabled !== false`, keyed by `req` via `WeakMap` (merging same-transaction entries). Waits `queueMicrotask` when `!req.transactionID`; otherwise resolves `PromiseLike` if needed and polls every `10` ms up to `5000` ms wait cap (`DEFAULT_WAIT_CAP_MS`). `flush()` waits for pending batches and in-flight `send()` calls up to `5000` ms (no-op when `enabled: false`). Never call `flush()` inside a hook.
- **Explicit `send()`:** When `enabled !== false`, normalizes and chunks targets, then posts immediately via transport without waiting for `req.transactionID` (rejects with `TypeError("payload-revalidate: invalid targets: ...")` on invalid targets and rejects on HTTP/network failure after retries; no-op when `enabled: false`). For `localizeStatus` transitions or bulk jobs using `context: { skipRevalidate: true }`, call `await revalidator.send(...)` only after the transaction that owns the write has committed (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you passed a `req` opened with `initTransaction`); if your code runs inside someone else's transaction (for example inside a hook or a job step sharing `req`), do not call `send()` there at all, because it posts before commit and rejects (throws when awaited) on failure.

---

## `@nexload-sdk/payload-revalidate/next` (`./next`)

Runtime: Next.js App Router Node.js runtime (`next >=16.4.5 <17.0.0`, uses `next/cache.js`). Do not use `runtime = "edge"`.

```ts
import type { Logger } from "@nexload-sdk/logger";

export type ReceiverOptions = (
  | { secret: string | readonly string[]; allowUnsigned?: never }
  | { allowUnsigned: true; secret?: never }
) & { logger?: Logger };

export function createRevalidateHandler(
  options: ReceiverOptions,
): (request: Request) => Promise<Response>;
```

- **Option validation (`TypeError` on invalid setup):** Requires plain object; throws if both `secret` and `allowUnsigned` are defined, if `secret` is `""`, empty array `[]`, contains non-string/empty elements, or if neither valid `secret` nor `allowUnsigned: true` is provided.
- **Validation order & responses:**
  1. `request.method !== "POST"` → `405` `{ error: "method_not_allowed" }`
  2. `!contentType?.toLowerCase().startsWith("application/json")` → `415` `{ error: "unsupported_media_type" }`
  3. Finite `content-length > 8192` → `413` `{ error: "payload_too_large" }`
  4. Missing `request.body` → `400` `{ error: "missing_body" }`
  5. Streamed body `> 8192` bytes UTF-8 → `413` `{ error: "payload_too_large" }`
  6. **Signed mode only (`secret` set; `!allowUnsigned && secret !== undefined`):** invalid/missing `x-revalidate-timestamp`, timestamp outside `±60` s (`TIMESTAMP_WINDOW_SECONDS`), or HMAC mismatch → `401` `{ error: "unauthorized" }`. With `allowUnsigned: true`, there is no signature or timestamp check (only method, content type, body presence/size, JSON schema, target count, and safe-pattern checks run), so anyone who can reach the route can trigger invalidations and `/api/revalidate` must be blocked at the public reverse proxy.
  7. JSON parse / shape failure → `400` (`"invalid_json"`, `"invalid_payload"`, `"invalid_tags"`, `"invalid_paths"`)
  8. `tags.length + paths.length` not in `1..50` → `400` `{ error: "invalid_batch_size" }`
  9. Any unsafe tag or path (including a `%` not followed by two hex digits) → `400` `{ error: "unsafe_target" }` (zero cache calls executed)
  10. Calls `revalidateTag(tag, "max")` for each tag and `revalidatePath(item.path, item.type)` for each path → `200` `{ revalidated: { tags, paths } }`. If a cache call throws → logs `revalidate.request.failed` (`outcome: "cache_error"`) and returns `500` `{ error: "cache_error" }`.

---

## `@nexload-sdk/payload-revalidate/testing` (`./testing`)

```ts
import type { Revalidator, RevalidatorOptions, WireBatch } from "@nexload-sdk/payload-revalidate";

export function createTestRevalidator(options?: Partial<RevalidatorOptions>): {
  revalidator: Revalidator;
  calls: WireBatch[];
  clear(): void;
};
```

Defaults `url` to `"http://test.invalid"` and replaces HTTP transport with an in-memory recorder pushing each `WireBatch` chunk into `calls`. `clear()` resets `calls.length = 0`. Zero network calls.

---

## Wire Format

Request: `POST {url}{endpoint}`

Headers:
- `content-type: application/json`
- `x-revalidate-timestamp` (`TIMESTAMP_HEADER`): Unix seconds decimal string (digits `^\d{1,12}$`, checked by receiver only in signed mode when `secret` is set)
- `x-revalidate-signature` (`SIGNATURE_HEADER`): signed mode only (sent when `secret` is truthy, checked by receiver only when `secret` is set); base64url HMAC-SHA256 (no padding) over `` `${timestamp}.${rawBody}` ``
- `x-trace-id`: trace headers from `@nexload-sdk/logger` `traceHeaders()`

Body JSON:
```json
{
  "tags": ["products", "product:fa:میز"],
  "paths": [{ "path": "/shop/%D9%85%DB%8C%D8%B2", "type": "page" }]
}
```

---

## Log Events

All logs use `@nexload-sdk/logger` child `{ module: "payload-revalidate" }`. Receiver attaches per-request `{ traceId: resolveTraceId(request.headers) }`.

| Event | Side | Level | Fields & Notes |
| --- | --- | --- | --- |
| `revalidate.client.disabled` | Sender | `debug` | Emitted once when `enabled: false`; msg `"payload-revalidate disabled"`. |
| `revalidate.batch.flushed` | Sender | `info` / `error` | `...meta`, `tagCount`, `pathCount`, `outcome: "ok"` (`info`) or `outcome: "failed"` + `err` (`error`). |
| `revalidate.batch.dropped` | Sender | `warn` | Wait-cap timeout on pending batch (`...meta`, `tagCount`, `pathCount`, `outcome: "dropped"`). |
| `revalidate.flush.timeout` | Sender | `warn` | `flush()` hit its wait cap before pending work finished (`outcome: "timeout"`); nothing is dropped. |
| `revalidate.target.dropped` | Sender | `warn` | `...meta`, `invalid`, `outcome: "dropped"`; msg `"invalid revalidate target dropped"`. |
| `revalidate.hook.failed` | Sender | `error` | `collection`/`global`, `id?`, `err`; caught error inside hook. |
| `revalidate.request.sent` | Sender | `info` | `...meta`, `attempt`, `durationMs`, `outcome: "ok"`, `tagCount`, `pathCount`. |
| `revalidate.request.retried` | Sender | `warn` | `...meta`, `attempt`, `durationMs`, `outcome: "retry"`, `tagCount`, `pathCount`, `status?`, `err`. |
| `revalidate.request.failed` | Sender, Receiver | `error` | Sender: `...meta`, `attempt`, `durationMs`, `outcome: "failed"`, `tagCount`, `pathCount`, `status?`, `err`. Receiver: `tagCount`, `pathCount`, `outcome: "cache_error"`, `err` (response `500` `{ error: "cache_error" }`). |
| `revalidate.request.handled` | Receiver | `info` | `tagCount`, `pathCount`, `outcome: "ok"` (on `200`). |
| `revalidate.request.rejected` | Receiver | `warn` | `outcome` (error reason string), `status` (`400`, `401` in signed mode only, `405`, `413`, `415`). |
