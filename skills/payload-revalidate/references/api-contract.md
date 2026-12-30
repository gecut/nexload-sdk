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
export type Targets = { tags?: string[]; paths?: PathTarget[]; expire?: string[] };
export type WireBatch = { tags: string[]; paths: WirePath[]; expire?: string[] };

export type Ctx<D> = {
  doc: D;
  previousDoc?: D;
  locale: TypedLocale | null;
  locales: TypedLocale[];
  operation: "create" | "update" | "delete";
  removed: boolean; // no version of the document is public after this write
  req: PayloadRequest;
};

export type Rules<D> = {
  tags?: string[] | ((ctx: Ctx<D>) => string[]);
  paths?: PathTarget[] | ((ctx: Ctx<D>) => PathTarget[]);
  expire?: string[] | ((ctx: Ctx<D>) => string[]);
  isPublic?: (doc: D) => boolean;
};

export type RevalidatorOptions = {
  url: string | undefined;
  secret?: string | undefined;
  enabled?: boolean;
  logger?: Logger;
  endpoint?: string;
  timeoutMs?: number;
  retries?: number;
  retryForMs?: number;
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
  enqueue(req: PayloadRequest, targets: Targets): void;
  send(targets: Targets): Promise<void>;
  flush(options?: { timeoutMs?: number }): Promise<boolean>;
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
| `url` | `string \| undefined` | — | Required non-empty trimmed string when `enabled !== false`; else throws `TypeError("payload-revalidate: url is required")`. An `http` or `https` URL without a username or password, else throws `TypeError("payload-revalidate: url must be an http or https URL without a username and password")`. Trailing slashes stripped. |
| `secret` | `string` | `undefined` | Optional on sender: when `enabled !== false` and truthy, signs requests with `x-revalidate-signature`; a missing or empty value silently sends unsigned requests that a signed receiver rejects with `401` (hooks only log the failure). In signed mode, throw on the server when `WEB_REVALIDATION_SECRET` is missing or empty, but not in `next build` of the CMS: there pass `enabled: false`. Leave `secret` out only when the receiver uses `allowUnsigned: true`. |
| `enabled` | `boolean` | `true` | When `false`, logs `debug` (`revalidate.client.disabled`) and returns hooks, `enqueue` and `send` that do nothing and a `flush` that gives `true`, without validating the other options. |
| `logger` | `Logger` | `@nexload-sdk/logger` | Creates child `{ module: "payload-revalidate" }`. |
| `endpoint` | `string` | `"/api/revalidate"` (`REVALIDATE_ENDPOINT`) | Normalized with leading `/`; appended to `url`. |
| `timeoutMs` | `number` | `3000` | Time limit of one request. `> 0` and `<= 2147483647`, else throws `TypeError("payload-revalidate: timeoutMs must be a number > 0 and <= 2147483647")`. |
| `retries` | `number` | `2` | Integer `>= 0`, else throws `TypeError("payload-revalidate: retries must be a finite integer >= 0")`. |
| `retryForMs` | `number` | `60000` | For hooks and `enqueue()` only. Finite number `>= 0`, else throws `TypeError("payload-revalidate: retryForMs must be a finite number >= 0")`. `0` leaves only `retries`. |

### Sender Runtime Semantics

- **Hook gating:** A hook does nothing when `enabled: false`, when `req.context.skipRevalidate === true`, or when it runs in another collection or global than its `slug`.
- **Hook errors:** An error in a rule is logged as `revalidate.hook.failed`. A failed read of the hook fails the save when `req.transactionID` belongs to a transaction, with the original error. Without a transaction it is logged.
- **Visibility (`defaultIsPublic`):** `doc.deletedAt == null && doc._status !== "draft"`. The rules run for each public document that the write affects:
  - Delete: the document, when it was public.
  - `_status` is not a string (no drafts, or `localizeStatus: true` with `locale === "all"`): `doc` and `previousDoc`, each when `isPublic` says so. No read of versions.
  - Draft save: none, when the main row is still published or older than the document. Otherwise it is an unpublish: the last public document, from `previousDoc` or from the versions.
  - Publish or public update: `doc`, and the last public document before it. A draft `previousDoc` is never public, whatever `isPublic` says, so the published versions are read (`-updatedAt`).
  - Restored version: Payload passes all locales, and the rules get the request locale (top-level fields only).
- **`ctx.removed`:** `true` after a delete, an unpublish, a trash, or when `isPublic(doc)` is `false`.
- **What expires without a rule:** the tags of the rule that name the `id` or `slug` of a removed document, the `id` or old `slug` of a renamed one, or the `slug` of an unpublished global. A tag names a value between separators (`: / . _ -`) or at an end: `product:12` names `12`, `product:121` does not. A result without a `slug` counts as a rename. With a localized `slug`, a publish over a draft and a restore also compare the stored slugs of all locales, and a change in another locale than the one of the request expires the tags with the `id`.
- **Locale context (`Ctx<D>`):** Without localization `locale: null` and `locales: []`. Otherwise `locales` has all codes and `locale = req.locale ?? defaultLocale` (`"all"` passed through as-is).
- **Target validation & chunking:**
  - Tags must match `/^[\p{L}\p{M}\p{N}_\-.:/]{1,256}$/u`.
  - Paths start with `"/"`, have `1..1024` characters after encoding, and take `type: "layout" | "page"`. A dynamic pattern (`/shop/[slug]`) without a `type` is invalid. Characters outside the safe set, `?` and `#` included, are percent-encoded as part of the path; a valid `%XX` stays; a lone surrogate is invalid.
  - A tag that is only in `expire` is added to `tags`.
  - Hooks and `enqueue()` drop invalid targets with `revalidate.target.dropped`. `send()` rejects with `TypeError("payload-revalidate: invalid targets: ...")`.
  - A request has at most 50 targets (`MAX_TARGETS`) and 8192 bytes (`MAX_BODY_BYTES`). A tag and its entry in `expire` stay together.
- **Batches:** With `afterCommitPlugin()` one for each transaction, also over several request objects, sent after the commit, never after a rollback. Without it, or without a transaction, one for each request object: sent when `req.transactionID` is cleared (polled every `10` ms), dropped after `5000` ms.
- **`enqueue(req, targets)`:** Adds to that batch. Returns at once and never throws. Respects `skipRevalidate`. An input that it cannot read is logged as `revalidate.enqueue.failed`.
- **Delivery:** One request at a time for each revalidator. Batches that arrive meanwhile are merged; an expired tag stays expired. Temporary errors: `408`, `429`, `>= 500`, network, timeout. Pause: `min(200 * 2 ** (n - 1), 5000)` ms plus up to 100 ms. A target is given up when it is older than `retryForMs` and failed more than `retries` times, or when the web app has not answered for `retryForMs` since it came and more than `retries` requests failed in that time. Other errors are final. Redirects are not followed and are final. At most 50,000 targets wait; the oldest are dropped above that.
- **`send(targets)`:** Posts at once, one chunk after the other, not through that queue. Each chunk is tried `1 + retries` times. Rejects with the first error. Never inside an open transaction.
- **`flush({ timeoutMs })`:** Default `5000`. Waits for batches of requests without the plugin, for delivery and for open `send()` calls. `true` when nothing waits and nothing was given up, dropped or failed meanwhile; `false` otherwise. It does not wait for a transaction that is still open. `TypeError` for a `timeoutMs` outside `> 0` and `<= 2147483647`. Never inside a hook.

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
  4. Missing `request.body` → `400` `{ error: "missing_body" }`. A body stream that fails → `400` `{ error: "unreadable_body" }`
  5. Streamed body `> 8192` bytes UTF-8 → `413` `{ error: "payload_too_large" }`
  6. **Signed mode only (`secret` set; `!allowUnsigned && secret !== undefined`):** invalid/missing `x-revalidate-timestamp`, timestamp outside `±60` s (`TIMESTAMP_WINDOW_SECONDS`), or HMAC mismatch → `401` `{ error: "unauthorized" }`. With `allowUnsigned: true`, there is no signature or timestamp check (only method, content type, body presence/size, JSON schema, target count, and safe-pattern checks run), so anyone who can reach the route can trigger invalidations and `/api/revalidate` must be blocked at the public reverse proxy.
  7. JSON parse / shape failure → `400` (`"invalid_json"`, `"invalid_payload"`, `"invalid_tags"`, `"invalid_paths"`, and `"invalid_expire"`, also for an `expire` tag that is not in `tags`)
  8. `tags.length + paths.length` not in `1..50` → `400` `{ error: "invalid_batch_size" }`
  9. Any unsafe tag or path (including a `%` not followed by two hex digits) → `400` `{ error: "unsafe_target" }` (zero cache calls executed)
  10. Calls `revalidateTag` once for each tag, with `{ expire: 0 }` when the tag is in `expire` or is one of the last 1,000 expired tags of the process, else with `"max"`, and `revalidatePath(item.path, item.type)` for each path → `200` `{ revalidated: { tags, paths, expire? } }`. Next.js applies it after the response. If a cache call throws → logs `revalidate.request.failed` (`outcome: "cache_error"`) and returns `500` `{ error: "cache_error" }`.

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

Defaults `url` to `"http://test.invalid"` and replaces HTTP transport with an in-memory recorder pushing each `WireBatch` chunk into `calls`, with `expire` when tags expire. `clear()` resets `calls.length = 0`. Zero network calls.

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
  "paths": [{ "path": "/shop/%D9%85%DB%8C%D8%B2" }],
  "expire": ["product:fa:میز"]
}
```

`expire` is a subset of `tags` and absent when empty. Version 1 ignores it.

---

## Log Events

All logs use `@nexload-sdk/logger` child `{ module: "payload-revalidate" }`. Receiver attaches per-request `{ traceId: resolveTraceId(request.headers) }`.

| Event | Side | Level | Fields & Notes |
| --- | --- | --- | --- |
| `revalidate.client.disabled` | Sender | `debug` | Emitted once when `enabled: false`; msg `"payload-revalidate disabled"`. |
| `revalidate.batch.flushed` | Sender | `info` / `error` | `...meta`, `tagCount`, `pathCount`, `outcome: "ok"` (`info`), or `outcome: "failed"` + `err` (`error`) for targets that were given up. |
| `revalidate.batch.dropped` | Sender | `warn` | `...meta`, `tagCount`, `pathCount`, `outcome: "dropped"`, `reason: "queue_full"` (more than 50,000 waited) or `"transaction_open"` (without the plugin, open for > 5000 ms). |
| `revalidate.flush.timeout` | Sender | `warn` | `flush()` reached its time limit (`outcome: "timeout"`); nothing is dropped. |
| `revalidate.target.dropped` | Sender | `warn` | `...meta`, `invalid`, `outcome: "dropped"`; hooks and `enqueue()`. |
| `revalidate.hook.failed` | Sender | `error` | `collection`/`global`, `id?`, `err`. |
| `revalidate.enqueue.failed` | Sender | `error` | `err`; nothing of that call is sent. |
| `revalidate.version.pruned` | Sender | `warn` | `collection`/`global`, `id?`; the history is full and has no older published version. |
| `revalidate.version.uncounted` | Sender | `warn` | `collection`/`global`, `id?`, `err`; without a transaction, the versions could not be counted. The targets are sent. |
| `revalidate.document.stripped` | Sender | `warn` | `collection`/`global`, `id?`, `missing` (`_status`, `slug`); add them to `forceSelect`. |
| `revalidate.request.sent` | Sender | `info` | `...meta`, `attempt`, `durationMs`, `outcome: "ok"`, `tagCount`, `pathCount`, `status`. |
| `revalidate.request.retried` | Sender | `warn` | `...meta`, `attempt`, `durationMs`, `outcome: "retry"`, `tagCount`, `pathCount`, `status?`, `err`. |
| `revalidate.request.failed` | Sender, Receiver | `error` | Sender: `...meta`, `attempt`, `durationMs`, `outcome: "failed"`, `tagCount`, `pathCount`, `status?`, `err`. Receiver: `tagCount`, `pathCount`, `expireCount`, `outcome: "cache_error"`, `err` (response `500` `{ error: "cache_error" }`). |
| `revalidate.request.handled` | Receiver | `info` | `tagCount`, `pathCount`, `expireCount`, `outcome: "ok"` (on `200`). |
| `revalidate.request.rejected` | Receiver | `warn` | `outcome` (error reason string), `status` (`400`, `401` in signed mode only, `405`, `413`, `415`). |

`...meta` is `collection`, `global` and `id`, each only when it is equal for all targets of the entry, and `traceIds` (up to 10) when the changes have several trace IDs. An `enqueue()` in the batch removes `collection` and `id`.
