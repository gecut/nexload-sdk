# Deployment & Security

## Signed Mode vs Unsigned Mode

`createRevalidateHandler` enforces an exclusive union: pass either `secret` or `allowUnsigned: true`, never both and never `secret: undefined` (throws `TypeError` at route initialization).

| Mode | Sender (`createRevalidator`) | Receiver (`createRevalidateHandler`) | When to use |
| --- | --- | --- | --- |
| Signed | `{ url, secret: process.env.WEB_REVALIDATION_SECRET }` | `{ secret: process.env.WEB_REVALIDATION_SECRET }` (or `string[]`) | Publicly reachable Next.js app or separate hosts. |
| Unsigned | `{ url }` (omit `secret`; still sends `x-revalidate-timestamp`) | `{ allowUnsigned: true }` | Private Docker-internal network where the public reverse proxy blocks `/api/revalidate`. |

### Signed Mode Verification Details

- Sender signs `` `${timestamp}.${rawBody}` `` using HMAC-SHA256 encoded as base64url (no padding) in `x-revalidate-signature` (`SIGNATURE_HEADER`) alongside Unix seconds in `x-revalidate-timestamp` (`TIMESTAMP_HEADER`).
- Receiver checks `verifyRevalidateRequest` using `timingSafeEqual` across UTF-8 buffers of the base64url digests.
- Sender uses `fetch(..., { redirect: "manual" })` so proxy/host redirects are never followed silently (`3xx` fails as non-retryable and logs `revalidate.request.failed`).

## Secret Rotation with Arrays

During zero-downtime key rotation, configure the receiver with an array of valid non-empty secrets (`secret: [newSecret, oldSecret]`):

1. Deploy the Next.js receiver with `secret: [newSecret, oldSecret]`. `verifyRevalidateRequest` evaluates every key in the array and returns `true` if any key matches via `timingSafeEqual`.
2. Switch the Payload CMS sender (`WEB_REVALIDATION_SECRET`) to `newSecret`.
3. Remove `oldSecret` from the receiver once the old key is no longer in flight.

Passing an empty array (`[]`) or an array containing empty/non-string entries throws `TypeError` at handler startup.

## Reverse Proxy Blocking (`allowUnsigned: true`)

In `allowUnsigned: true` mode, any caller who can reach `/api/revalidate` can trigger Next.js cache invalidation and force database load. You must block public access to `/api/revalidate` at the reverse proxy while keeping the internal container URL reachable from Payload.

Use the exact Traefik, Nginx, or Caddy snippets in `packages/payload-revalidate/README.md` (`## Security`):
- **Traefik:** Match `Host(...) && PathPrefix("/api/revalidate")` with a deny middleware (`ipAllowList`).
- **Nginx:** Match `location ^~ /api/revalidate` in the public `server` block and return `403` (or `404`).
- **Caddy:** Match `@revalidate path /api/revalidate /api/revalidate/*` and `respond @revalidate 403` before `reverse_proxy`.
- **Verify:** Run the `curl -i -X POST` check from `packages/payload-revalidate/README.md#verify-with-curl` against the public edge to confirm `403` or `404`, while the Payload container reaches the internal service URL.

## Limits & Input Bounds

| Limit | Constant / Value | Enforcement |
| --- | --- | --- |
| Max targets per request | `MAX_TARGETS = 50` | Sender chunks batches automatically; receiver rejects `0` or `> 50` total (`tags + paths`) with `400` (`invalid_batch_size`). |
| Max body size | `MAX_BODY_BYTES = 8192` bytes UTF-8 | Sender chunks by serialized byte length; receiver checks `content-length` and streaming byte count, rejecting `> 8192` with `413` (`payload_too_large`). |
| Timestamp replay window | `TIMESTAMP_WINDOW_SECONDS = 60` (`±60` s) | Receiver rejects invalid timestamps (`!/^\d{1,12}$/`) or `Math.abs(now - ts) > 60` with `401` (`unauthorized`). |
| Tag format | `/^[\p{L}\p{M}\p{N}_\-.:/]{1,256}$/u` | Sender drops in hooks (`warn`) or throws in `send()`; receiver rejects with `400` (`unsafe_target`). |
| Path format & length | Leading `/`, max `1024` chars, safe URI chars | Sender normalizes UTF-8 without double-encoding `%XX`; receiver rejects with `400` (`unsafe_target`). |
| Transaction wait cap | `5000` ms (`10` ms poll interval) | Pending batch dropped with `revalidate.batch.dropped` if DB transaction stays open `> 5000` ms. |

Atomic validation: a batch with even one invalid target is rejected by the receiver with `400` and triggers zero `revalidateTag` or `revalidatePath` calls.

## Runtime Constraints

- **Sender (`.`):** Node.js (`>=20.9.0`), dual ESM/CJS, never imports `next` or `next/*`.
- **Receiver (`./next`):** Next.js App Router Node.js runtime (`next/cache`). Do not export `runtime = "edge"`.

## Limitations (from README)

- **`versions.maxPerDoc: 1`:** Recovering the prior published snapshot when `previousDoc` is a draft requires at least two retained versions; `maxPerDoc: 1` prevents recovering older published snapshots.
- **`localizeStatus: true` collections:** With `localizeStatus`, `_status` reaches the hooks as a string for a normal single-locale request (localized fields are flattened) and as a per-locale map when the request locale is `"all"`. A custom `isPublic` in `Rules` must handle both shapes (string: compare to `"published"`; map: check the locale(s) you care about). Snapshot resolution and published-version recovery are not guaranteed to be correct for `localizeStatus` collections in v1; therefore, after unpublishing or publishing a renamed draft in such a collection, call `await revalidator.send({ tags, paths })` explicitly with the old targets **after** the Payload operation has returned (the transaction has committed), in the code that performs the transition, and **never** from inside a hook (because `send()` posts immediately before commit and throws on failure, which would fail the save). Stable or `id`-based tags alone do not fix this, because when no snapshot is public the hook emits no targets.
- **No durable delivery:** Batches are held in memory per transaction and retried with bounded backoff; if the process crashes or retries exhaust, the batch is dropped and logged.
- **No multi-target fan-out:** Each `createRevalidator` instance posts to a single `url` (instantiate multiple revalidators to notify multiple frontends).
- **Never call `flush()` from a hook:** Calling `flush()` inside a collection or global hook deadlocks against the open transaction until the 5000 ms wait cap expires.
- **5-second transaction wait cap:** A batch whose transaction stays open longer than 5000 ms after the hook ran is dropped with `revalidate.batch.dropped` (sending early could refill caches with uncommitted data); use `context: { skipRevalidate: true }` and call `await revalidator.send(...)` **after** the Payload operation has returned (the transaction has committed), in the code that performed the operation, and **never** from inside a hook (because `send()` posts immediately before commit and throws on failure, which would fail the save).
