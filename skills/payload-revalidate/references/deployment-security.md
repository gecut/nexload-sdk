# Deployment & Security

## Signed Mode vs Unsigned Mode

`createRevalidateHandler` enforces an exclusive union: pass either `secret` or `allowUnsigned: true`, never both and never `secret: undefined` or `allowUnsigned: false` (throws `TypeError` at route initialization). On the sender, `secret` is optional, so a missing or empty `WEB_REVALIDATION_SECRET` silently makes the CMS send unsigned requests that a signed receiver rejects with `401` (hooks only log the failure).

| Mode | Sender (`createRevalidator`) | Receiver (`createRevalidateHandler`) | When to use |
| --- | --- | --- | --- |
| Signed | `{ url, secret }` (after failing fast if `WEB_REVALIDATION_SECRET` is missing or empty) | `{ secret }` or `string[]` (after failing fast if `WEB_REVALIDATION_SECRET` is missing or empty) | Publicly reachable Next.js app or separate hosts. |
| Unsigned | `{ url }` (leave `secret` out; still sends `x-revalidate-timestamp`) | `{ allowUnsigned: true }` (no signature or timestamp check) | Private Docker-internal network where the public reverse proxy blocks `/api/revalidate`. |

In signed mode, read `WEB_REVALIDATION_SECRET` and fail fast at startup when it is missing or empty, then pass the defined string to `createRevalidator`:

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

Leave `secret` out only when the receiver uses `allowUnsigned: true`.

### Signed Mode Verification Details

- Sender signs `` `${timestamp}.${rawBody}` `` using HMAC-SHA256 encoded as base64url (no padding) in `x-revalidate-signature` (`SIGNATURE_HEADER`) alongside Unix seconds in `x-revalidate-timestamp` (`TIMESTAMP_HEADER`).
- In signed mode only (`secret` set), receiver checks `verifyRevalidateRequest` using `timingSafeEqual` across UTF-8 buffers of the base64url digests.
- Sender uses `fetch(..., { redirect: "manual" })` so proxy/host redirects are never followed silently (`3xx` fails as non-retryable and logs `revalidate.request.failed`).

## Secret Rotation with Arrays

During zero-downtime key rotation, configure the receiver with an array of valid non-empty secrets (`secret: [newSecret, oldSecret]`):

1. Deploy the Next.js receiver with `secret: [newSecret, oldSecret]`. `verifyRevalidateRequest` evaluates every key in the array and returns `true` if any key matches via `timingSafeEqual`.
2. Switch the Payload CMS sender (`WEB_REVALIDATION_SECRET`) to `newSecret`.
3. Remove `oldSecret` from the receiver once the old key is no longer in flight.

Passing an empty array (`[]`) or an array containing empty/non-string entries throws `TypeError` at handler startup.

## Reverse Proxy Blocking (`allowUnsigned: true`)

With `allowUnsigned: true`, there is no HMAC signature or timestamp check—only method (`POST`), content type (`application/json`), body presence and body size (`<= 8192` bytes UTF-8), JSON schema, target count (`1..50`), and safe tag/path pattern checks run. Anyone who can reach `/api/revalidate` can trigger Next.js cache invalidation and force database load, so you must block public access to `/api/revalidate` at the public reverse proxy while keeping the internal container URL reachable from Payload.

Use the exact Traefik, Nginx, or Caddy snippets in `packages/payload-revalidate/README.md` (`## Security`):
- **Traefik:** Match `Host(...) && PathPrefix("/api/revalidate")` with a deny middleware (`ipAllowList`).
- **Nginx:** Match `location ^~ /api/revalidate` in the public `server` block and return `403` (or `404`).
- **Caddy:** Match `@revalidate path /api/revalidate /api/revalidate/*` and `respond @revalidate 403` before `reverse_proxy`.
- **Verify:** Run the `curl -i -X POST` check from `packages/payload-revalidate/README.md#verify-with-curl` against the public edge to confirm `403` or `404`, while the Payload container reaches the internal service URL.

## Limits & Input Bounds

| Limit | Constant / Value | Enforcement |
| --- | --- | --- |
| Max targets per request | `MAX_TARGETS = 50` | Sender chunks batches automatically (when `enabled !== false`); receiver rejects `0` or `> 50` total (`tags + paths`) with `400` (`invalid_batch_size`). |
| Max body size | `MAX_BODY_BYTES = 8192` bytes UTF-8 | Sender chunks by serialized byte length (when `enabled !== false`); receiver checks `content-length` and streaming byte count, rejecting `> 8192` with `413` (`payload_too_large`). |
| Timestamp replay window | `TIMESTAMP_WINDOW_SECONDS = 60` (`±60` s) | **Signed mode only (`secret` set):** receiver rejects invalid/missing timestamps (`!/^\d{1,12}$/`) or `Math.abs(now - ts) > 60` with `401` (`unauthorized`). Not checked when `allowUnsigned: true`. |
| Tag format | `/^[\p{L}\p{M}\p{N}_\-.:/]{1,256}$/u` | Sender drops in hooks (`warn`) or rejects in `send()` (when `enabled !== false`); receiver rejects with `400` (`unsafe_target`). |
| Path format & length | Leading `/`, max `1024` chars, safe URI chars | Sender normalizes UTF-8 without double-encoding `%XX` (drops in hooks or rejects in `send()` when `enabled !== false`); receiver rejects with `400` (`unsafe_target`). |
| Transaction wait cap (only without `afterCommitPlugin()`) | `5000` ms (`10` ms poll interval) | When `enabled !== false`, pending batch dropped with `revalidate.batch.dropped` if DB transaction stays open `> 5000` ms. |

Atomic validation: a batch with even one invalid target is rejected by the receiver with `400` and triggers zero `revalidateTag` or `revalidatePath` calls.

## Runtime Constraints

- **Sender (`.`):** Node.js (`^22.23.5 || ^24.22.3 || >=26.13.1`), ESM only, never imports `next` or `next/*`.
- **Receiver (`./next`):** Next.js App Router Node.js runtime (`next/cache`). Do not export `runtime = "edge"`.

## Limitations (from README)

- **`versions.maxPerDoc: 1`:** Recovering the prior published snapshot when `previousDoc` is a draft requires at least two retained versions; `maxPerDoc: 1` prevents recovering older published snapshots.
- **`localizeStatus: true` collections:** With `localizeStatus`, `_status` reaches the hooks as a string for a normal single-locale request (localized fields are flattened) and as a per-locale map when the request locale is `"all"`. A custom `isPublic` in `Rules` must handle both shapes (string: compare to `"published"`; map: check the locale(s) you care about). Snapshot resolution and published-version recovery are not guaranteed to be correct for `localizeStatus` collections in v1, and stable or `id`-based tags alone do not fix this because when no snapshot is public the hook emits no targets. After unpublishing or publishing a renamed draft in such a collection, call `await revalidator.send({ tags, paths })` with the old targets only after the transaction that owns the write has committed (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you passed a `req` opened with `initTransaction`); if your code runs inside someone else's transaction (such as a hook or a job step sharing `req`), do not call `send()` there at all, because it posts before commit and throws on failure.
- **No durable delivery:** Batches are held in memory per transaction and retried with bounded backoff; if the process crashes or retries exhaust, the batch is dropped and logged.
- **No multi-target fan-out:** Each `createRevalidator` instance posts to a single `url` (instantiate multiple revalidators to notify multiple frontends).
- **Never call `flush()` from a hook:** Calling `flush()` inside a collection or global hook deadlocks against the open transaction until the 5000 ms wait cap expires.
- **5-second transaction wait cap (only without `afterCommitPlugin()`; with the plugin, batches are sent exactly on commit and discarded on rollback):** A batch whose transaction stays open longer than 5000 ms after the hook ran is dropped with `revalidate.batch.dropped` (sending early could refill caches with uncommitted data); use `context: { skipRevalidate: true }` and call `await revalidator.send(...)` only after the transaction that owns the write has committed (when a top-level Local API call without an open-transaction `req` returns, or after `await commitTransaction(req)` if you passed a `req` opened with `initTransaction`). If your code runs inside someone else's transaction (for example inside a hook or a job step sharing `req`), do not call `send()` there at all, because it posts before commit and throws on failure.
