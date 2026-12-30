# @nexload-sdk/payload-revalidate

**Per-transaction Payload CMS cache revalidation hooks and Next.js route handler.**

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payload-revalidate)](https://www.npmjs.com/package/@nexload-sdk/payload-revalidate)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Payload 3 | Next 16](https://img.shields.io/badge/runtime-Node%20%7C%20Payload%203%20%7C%20Next%2016-lightgrey.svg)

## Table of contents

- [Install](#install)
- [Runtime constraints](#runtime-constraints)
- [Sender setup](#sender-setup)
- [Collection and global hooks](#collection-and-global-hooks)
- [Visibility and `isPublic`](#visibility-and-ispublic)
- [Bulk jobs and `flush()`](#bulk-jobs-and-flush)
- [Receiver](#receiver)
- [Security](#security)
- [Shared tag map pattern](#shared-tag-map-pattern)
- [Wire format](#wire-format)
- [Logging events](#logging-events)
- [Testing](#testing)
- [Limitations](#limitations)
- [Agent skills](#agent-skills)
- [License](#license)

## Install

```bash
pnpm add @nexload-sdk/payload-revalidate payload
# or
npm install @nexload-sdk/payload-revalidate payload
```

In your Next.js storefront app (for the `./next` subpath):

```bash
pnpm add @nexload-sdk/payload-revalidate next
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `payload` | `>=3.95.0 <4.0.0` | Required |
| `next` | `>=16.4.5 <17.0.0` | Optional (`@nexload-sdk/payload-revalidate/next` only) |

## Runtime constraints

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
- **Sender (`@nexload-sdk/payload-revalidate`):** Runs in Node.js on the Payload CMS server. The root entry never imports `next` or `next/*`.
- **Receiver (`@nexload-sdk/payload-revalidate/next`):** Runs in the Next.js Node.js runtime (`next/cache`). Do not configure the route handler with `runtime = "edge"`.
- **Testing (`@nexload-sdk/payload-revalidate/testing`):** In-memory test revalidator with zero network calls.

## Sender setup

Create a single `revalidator` instance in your Payload server and share it across collections, globals, and jobs.

```ts
import { createRevalidator } from "@nexload-sdk/payload-revalidate";

const secret = process.env.WEB_REVALIDATION_SECRET;
if (!secret) {
  throw new Error("WEB_REVALIDATION_SECRET is required");
}

export const revalidator = createRevalidator({
  url: process.env.WEB_URL,
  secret,
});
```

If `enabled` is not `false` and `url` is `undefined` or empty, `createRevalidator` throws `TypeError` at creation time. Because the sender's `secret` is optional, a missing or empty `WEB_REVALIDATION_SECRET` silently makes the CMS send unsigned requests that a signed receiver rejects with `401` (hooks only log the failure), so fail fast at startup in signed mode before passing `secret`. Leave `secret` out only when the receiver uses `allowUnsigned: true`. Set `enabled: false` in environments where revalidation should be disabled without removing hooks.

### `RevalidatorOptions`

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `url` | `string \| undefined` | — | Base URL of the Next.js app (required when `enabled !== false`) |
| `secret` | `string` | `undefined` | Shared HMAC-SHA256 secret. Omit only when the receiver uses `allowUnsigned: true` behind a private network |
| `enabled` | `boolean` | `true` | When `false`, hooks and `send()` are no-ops and one debug log is emitted at creation |
| `logger` | `Logger` | `@nexload-sdk/logger` default | Custom logger instance; a child `{ module: "payload-revalidate" }` is created |
| `endpoint` | `string` | `"/api/revalidate"` (`REVALIDATE_ENDPOINT`) | Receiver path appended to `url` |
| `timeoutMs` | `number` | `3000` | Per-attempt HTTP request timeout in milliseconds |
| `retries` | `number` | `2` | Retry count after initial failure (up to 3 total attempts; retries on network errors, aborts, `408`, `429`, `5xx`) |

## Collection and global hooks

Hooks resolve public snapshots, collect targets into a per-transaction batch, and return immediately without awaiting HTTP requests or throwing on network errors.

### Composing with existing hooks

Spread `hooks(slug, rules)` alongside your existing collection hooks:

```ts
import type { CollectionConfig } from "payload";
import { revalidator } from "../lib/revalidator";

const productHooks = revalidator.hooks("products", {
  tags: ({ doc }) => ["products", `product:${doc.slug}`],
  paths: ({ doc }) => [`/shop/${doc.slug}`],
});

export const Products: CollectionConfig = {
  slug: "products",
  hooks: {
    afterChange: [myExistingAfterChangeHook, ...productHooks.afterChange],
    afterDelete: [...productHooks.afterDelete],
  },
  // ...fields
};
```

### Locale-scoped tags

`Ctx` provides `locales` (all configured locale codes, or `[]` when localization is off) and `locale` (the active request locale, default locale when omitted, or `null` when localization is off; `"all"` is passed through as-is, in which case localized fields on `doc` are locale maps).

Because a save in one locale can stale other locales via non-localized fields, emit tags across `locales`:

```ts
const productHooks = revalidator.hooks("products", {
  tags: ({ doc, locales }) => [
    "products",
    ...locales.map((l) => `product:${l}:${doc.id}`),
  ],
});
```

When slugs are localized, build cross-locale tags from a non-localized identifier or resolve each locale's slug yourself.

### Global hooks

Use `globalHooks(slug, rules)` for Payload globals:

```ts
import type { GlobalConfig } from "payload";
import { revalidator } from "../lib/revalidator";

const settingsHooks = revalidator.globalHooks("site-settings", {
  tags: ["site-settings"],
  paths: [{ path: "/", type: "layout" }],
});

export const SiteSettings: GlobalConfig = {
  slug: "site-settings",
  hooks: {
    afterChange: [...settingsHooks.afterChange],
  },
  // ...fields
};
```

## Visibility and `isPublic`

By default, `isPublic(doc)` returns `doc.deletedAt == null && doc._status !== "draft"` (collections without drafts count as public unless trashed).

| Change | Resolved snapshots |
| --- | --- |
| Draft save or autosave, including over a live doc | none |
| Create published, publish, restore from trash | new doc |
| Update of a public doc (incl. rename, category move) | new doc and previous doc |
| Unpublish, trash, hard delete of a public doc | last public doc |

Rules run once per resolved snapshot with `doc` set to that snapshot; results are unioned and deduplicated.

When `previousDoc` is a draft (for example, publishing after a renamed draft or unpublishing after saving a draft), the hook performs one extra version lookup (`findVersions` / `findGlobalVersions` within the same transaction) to recover the prior published snapshot. Collections or globals configured with `versions: { maxPerDoc: 1 }` retain only the latest version, so older published snapshots cannot be recovered in those cases.

### Custom `isPublic` and `localizeStatus`

Override `isPublic` in `Rules` for flag-based visibility (such as `isActive`) or collections with `localizeStatus: true` (where `_status` is a per-locale map rather than a string):

```ts
const postHooks = revalidator.hooks("posts", {
  isPublic: (doc) => doc.deletedAt == null && doc.isActive === true,
  tags: ({ doc }) => [`post:${doc.slug}`],
});
```

## Bulk jobs and `flush()`

### Bulk jobs with `skipRevalidate`

Skip per-document hooks inside bulk operations with `req.context.skipRevalidate = true`, then call `await revalidator.send(...)` only after the transaction that owns the write has committed: for a top-level Local API call that does not receive a `req` with an open transaction (as below), that is when the call returns, or after `await commitTransaction(req)` if you pass a `req` whose transaction you opened yourself (`initTransaction`). If your code runs inside someone else's transaction (for example inside a hook or a job step sharing `req`), do not call `send()` there at all.

```ts
await payload.update({
  collection: "products",
  where: { category: { equals: categoryId } },
  data: { discountPercent: 10 },
  context: { skipRevalidate: true },
});

await revalidator.send({
  tags: ["products", `category:${categorySlug}`],
});
```

> [!CAUTION]
> **Never call `revalidator.send(...)` from inside a hook or someone else's transaction (such as a job step sharing `req`).** Unlike hooks, `send()` posts immediately (before commit) and throws on failure (`TypeError` if any target in `targets` is invalid, or a request error if delivery fails), which would fail the save. Call `send()` only after the transaction that owns the write has committed: when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you opened the transaction yourself (`initTransaction`).

### `flush()`

`await revalidator.flush()` waits for all pending transaction waiters and in-flight HTTP sends (bounded by the 5000 ms wait cap). With `afterCommitPlugin()` installed, it waits only for sends already started by a commit. Use it in tests, CLI scripts, or Next.js `after()` / `waitUntil()`.

> [!CAUTION]
> **Never call `flush()` from a hook.** Inside an open transaction, the database commit waits on the hook while `flush()` waits on the transaction to clear, causing `flush()` to hit the 5000 ms wait cap and drop the batch.

### Exact commit timing with `afterCommitPlugin`

Without extra setup, the sender polls `req.transactionID` to learn that a transaction ended, and it cannot tell a commit from a rollback. Install `afterCommitPlugin()` from `@nexload-sdk/payload-hooks` (or use `nexloadPreset()`, which installs it) to make batches commit-exact:

```ts
import { afterCommitPlugin } from "@nexload-sdk/payload-hooks";

export default buildConfig({
  plugins: [afterCommitPlugin()],
  // ...
});
```

With the plugin installed on the Payload instance, a batch created inside a transaction is:

- sent exactly when the transaction commits (the HTTP send starts after the commit and the commit does not wait for it);
- never sent after a rollback (the batch is discarded silently, with no `revalidate.batch.dropped` warning);
- not subject to the 5-second transaction wait cap, so long transactions still revalidate.

Requests without a transaction behave the same with or without the plugin. `flush()` waits for in-flight sends; it does not wait for transactions that have not committed yet.

## Receiver

Mount `createRevalidateHandler` at `app/api/revalidate/route.ts` in your Next.js App Router app:

```ts
// Signed mode (publicly reachable Next.js or separate hosts)
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

export const POST = createRevalidateHandler({
  secret: process.env.WEB_REVALIDATION_SECRET,
});
```

During secret rotation, pass an array of secrets (`secret: [newSecret, oldSecret]`); the receiver accepts a valid signature from any listed key.

For private Docker-internal deployments where `/api/revalidate` is blocked at the public reverse proxy:

```ts
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

export const POST = createRevalidateHandler({ allowUnsigned: true });
```

`createRevalidateHandler` throws `TypeError` at creation if neither `secret` nor `allowUnsigned: true` is provided (including `secret: undefined`), or if both are specified.

The receiver validates in order before calling `revalidateTag` or `revalidatePath`:
1. `POST` method (`405`)
2. `content-type: application/json` (`415`)
3. Request body present (`400`) and `<= 8192` bytes UTF-8 (`413`, enforced while streaming)
4. HMAC signature and `±60` s timestamp window when signed (`401`)
5. Valid JSON schema, `1..50` targets, and every tag/path matches the safe pattern (`400`)

A batch with even one invalid target is rejected with `400` and triggers zero cache calls.

## Security

> [!WARNING]
> In `allowUnsigned: true` mode, anyone who can reach `/api/revalidate` can trigger cache invalidation and force database load. You **must** block public access to `/api/revalidate` at your reverse proxy while keeping the internal container URL reachable from Payload.

### Traefik

Block `/api/revalidate` on the public router using a middleware or lower-priority deny router:

```yaml
http:
  routers:
    web-block-revalidate:
      rule: "Host(`example.com`) && PathPrefix(`/api/revalidate`)"
      priority: 100
      service: block-service
      middlewares:
        - deny-revalidate
  middlewares:
    deny-revalidate:
      ipAllowList:
        sourceRange:
          - "127.0.0.1/32"
```

### Nginx

Return `403` (or `404`) for `/api/revalidate` in the public `server` block:

```nginx
location ^~ /api/revalidate {
  return 403;
}
```

### Caddy

Respond with `403` before `reverse_proxy` in your `Caddyfile`:

```caddyfile
example.com {
  @revalidate path /api/revalidate /api/revalidate/*
  respond @revalidate 403

  reverse_proxy web:3000
}
```

### Verify with `curl`

Confirm a public `POST` is blocked by the proxy (`403` or `404`), while the CMS container can still reach the internal service URL:

```bash
# Public edge (must return 403 or 404)
curl -i -X POST https://example.com/api/revalidate \
  -H "content-type: application/json" \
  -d '{"tags":["products"]}'
```

## Shared tag map pattern

Keep tag builders in a shared contracts package as an `as const` object so Payload hooks and Next.js `"use cache"` / `cacheTag()` calls cannot drift:

```ts
export const CACHE_TAGS = {
  products: "products",
  product: (locale: string, slug: string) => `product:${locale}:${slug}`,
  siteSettings: "site-settings",
} as const;
```

## Wire format

Requests are sent as `POST {url}{endpoint}` with:

- `content-type: application/json`
- `x-revalidate-timestamp`: Unix seconds as a decimal string (`TIMESTAMP_HEADER`)
- `x-revalidate-signature`: base64url HMAC-SHA256 (no padding) over `` `${timestamp}.${rawBody}` `` (`SIGNATURE_HEADER`, signed mode only)
- `x-trace-id`: trace header from `@nexload-sdk/logger`

Body JSON:

```json
{
  "tags": ["products", "product:fa:میز"],
  "paths": [{ "path": "/shop/%D9%85%DB%8C%D8%B2", "type": "page" }]
}
```

- **Max targets per request:** `50` (`MAX_TARGETS`)
- **Max body size:** `8192` bytes UTF-8 (`MAX_BODY_BYTES`)
- **Timestamp window:** `±60` seconds (`TIMESTAMP_WINDOW_SECONDS`)
- **Path encoding:** Sender normalizes with `encodeURI(decodeURI(path))`; invalid tags or paths in hooks are dropped with a warning log.

## Logging events

All logs use `@nexload-sdk/logger` with child bindings `{ module: "payload-revalidate" }`.

| Event | Side | Level | Meaning |
| --- | --- | --- | --- |
| `revalidate.client.disabled` | Sender | `debug` | `createRevalidator` created with `enabled: false` |
| `revalidate.batch.flushed` | Sender | `info` | Transaction batch flushed to sender |
| `revalidate.batch.dropped` | Sender | `warn` | Only without `afterCommitPlugin`: transaction wait cap exceeded; the pending batch is discarded (`outcome: "dropped"`) |
| `revalidate.flush.timeout` | Sender | `warn` | `flush()` hit its wait cap before pending work finished (`outcome: "timeout"`); nothing is dropped |
| `revalidate.target.dropped` | Sender | `warn` | Invalid tag or path dropped in hook (`outcome: "dropped"`) |
| `revalidate.hook.failed` | Sender | `error` | Hook rule or snapshot resolution threw |
| `revalidate.request.sent` | Sender | `info` | Batch POST succeeded |
| `revalidate.request.retried` | Sender | `warn` | Retryable failure (`408`, `429`, `5xx`, network, timeout) |
| `revalidate.request.failed` | Sender, Receiver | `error` | Sender: non-retryable response or retries exhausted. Receiver: `revalidateTag`/`revalidatePath` threw (`outcome: "cache_error"`, response `500` `{ error: "cache_error" }`) |
| `revalidate.request.handled` | Receiver | `info` | Valid request revalidated tags/paths (`200`) |
| `revalidate.request.rejected` | Receiver | `warn` | Request rejected (`400`, `401`, `405`, `413`, `415`) |

## Testing

Use `createTestRevalidator` from `@nexload-sdk/payload-revalidate/testing` to capture dispatched `WireBatch` objects in memory without making HTTP requests:

```ts
import { createTestRevalidator } from "@nexload-sdk/payload-revalidate/testing";

const { revalidator, calls, clear } = createTestRevalidator();
```

## Limitations

- **`versions.maxPerDoc: 1`:** When `previousDoc` is a draft, recovering the prior published snapshot requires at least two retained versions; setting `maxPerDoc: 1` prevents recovering older published snapshots.
- **`localizeStatus` collections:** With `localizeStatus`, `_status` reaches the hooks as a string for a normal single-locale request (localized fields are flattened) and as a per-locale map when the request locale is `"all"`. A custom `isPublic` predicate in `Rules` must handle both shapes (string: compare to `"published"`; map: check the locale(s) you care about). Snapshot resolution and published-version recovery are not guaranteed to be correct for `localizeStatus` collections in v1, and stable or `id`-based tags alone do not fix this because when no snapshot is public the hook emits no targets. After unpublishing, or after publishing a renamed draft, in such a collection, call `await revalidator.send({ tags, paths })` with the old targets only after the transaction that owns the write has committed (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you passed a `req` opened with `initTransaction`); if your code runs inside someone else's transaction (such as a hook or a job step sharing `req`), do not call `send()` there at all because it posts before commit and throws on failure.
- **No durable delivery:** Batches are held in memory per transaction and retried with bounded backoff; if the process crashes or all retries fail, the batch is dropped and logged.
- **No multi-target fan-out:** Each `createRevalidator` instance posts to a single `url` (instantiate multiple revalidators if you need to notify multiple frontends).
- **Never call `flush()` from a hook, or `send()` inside an open transaction:** Calling `flush()` inside a collection or global hook deadlocks against the open transaction until the 5000 ms wait cap expires. Calling `revalidator.send(...)` inside someone else's transaction (such as a hook or a job step sharing `req`) posts immediately before commit and throws on failure; call `send()` only after the transaction that owns the write has committed (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you passed a `req` opened with `initTransaction`).
- **5-second transaction wait cap (only without `afterCommitPlugin`):** Without [`afterCommitPlugin()`](#exact-commit-timing-with-aftercommitplugin) installed, a batch whose transaction stays open longer than 5 seconds after the hook ran is dropped with a `revalidate.batch.dropped` warning (sending early could refill the cache with uncommitted data); long bulk jobs should use `context.skipRevalidate` and call `await revalidator.send(...)` only after the transaction that owns the write has committed (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you passed a `req` opened with `initTransaction`). If your code runs inside someone else's transaction (for example inside a hook or a job step sharing `req`), do not call `send()` there at all.

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/payload-revalidate/skills/`:

- `payload-revalidate` — `skills/payload-revalidate/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
