# Deployment & Security

## Prebuilt pages

On a page that is not built ahead, a removed document is gone on the next request. For a slug from `generateStaticParams` it depends on the page and on `partialPrefetching` in `next.config`. This was measured on Next.js 16.5.3 with `cacheComponents: true`, with one new server for each case and five reads after the `200`. A changed document gives the same result as a removed one. A server that has already handled other changes can give a better result, so do not rely on one that you see there.

| Page reads `params` | `partialPrefetching` | `"max"` | `expire` | `expire` and the literal path | `expire` and the typed pattern |
| --- | --- | --- | --- | --- | --- |
| at the top | unset | old once | new at once | new at once | new at once |
| inside `<Suspense>` | unset | old once | **old on all five reads** | **old on all five reads** | new at once |
| at the top | `true` | old once | old once | old once | **HTTP 500 on all five reads** |
| inside `<Suspense>` | `true` | old once | old once | old once | new at once |

If your app has pages with `generateStaticParams`, do one of the two:

- **Set `partialPrefetching: true`, and do not send the typed pattern.** The old page is shown at most once. This is the default advice, and Next.js recommends the option for new projects.
- **Leave the option unset, and return the typed pattern next to the tag:** `paths: [{ path: "/product/[slug]", type: "page" }]`. This also refreshes the other pages of the pattern. Remove the pattern before you set `partialPrefetching: true`.

## Deploy order and replicas

- **Versions 1 and 2 work together in either order.** An old receiver ignores `expire` and uses `"max"`, so a removed page stays until its cache time ends. Deploy the web app first when you can.
- **One step has an order.** With pages from `generateStaticParams` that read `params` inside `<Suspense>` and `partialPrefetching` unset, choose one of the two ways above before the CMS starts to send `expire`.
- **Update `@nexload-sdk/payload-hooks`, `payload-preset` and `payment` together with this package:** all need the same major of `payload-hooks`.
- **Several replicas:** The default cache of `"use cache"` and the memory of expired tags live in one process. Use a shared cache handler, or one revalidator for each replica.

## Signed Mode vs Unsigned Mode

`createRevalidateHandler` enforces an exclusive union: pass either `secret` or `allowUnsigned: true`, never both and never `secret: undefined` or `allowUnsigned: false` (throws `TypeError` when the handler is created). On the sender, `secret` is optional, so a missing or empty `WEB_REVALIDATION_SECRET` silently makes the CMS send unsigned requests that a signed receiver rejects with `401` (hooks only log the failure).

| Mode | Sender (`createRevalidator`) | Receiver (`createRevalidateHandler`) | When to use |
| --- | --- | --- | --- |
| Signed | `{ url, secret }` (throws on the server if `WEB_REVALIDATION_SECRET` is missing or empty, off in `next build`) | `{ secret }` or `string[]`, created when the first request comes (see below) | Publicly reachable Next.js app or separate hosts. |
| Unsigned | `{ url }` (leave `secret` out; still sends `x-revalidate-timestamp`) | `{ allowUnsigned: true }` (no signature or timestamp check) | Private Docker-internal network where the public reverse proxy blocks `/api/revalidate`. |

In signed mode, throw on the server when `WEB_REVALIDATION_SECRET` is missing or empty, but not in `next build` of the CMS:

```ts
import { createRevalidator, type Revalidator } from "@nexload-sdk/payload-revalidate";

// `next build` of the CMS loads this file too, and needs no secret or URL.
const isBuild = process.env.NEXT_PHASE === "phase-production-build";
const secret = process.env.WEB_REVALIDATION_SECRET;

if (!secret && !isBuild) throw new Error("WEB_REVALIDATION_SECRET is required");

// Next.js gives `instrumentation.ts` a copy of this file of its own. Both copies use one sender, so a `flush()` there waits
// for the changes that the routes saved.
const shared = globalThis as { revalidator?: Revalidator };

export const revalidator = (shared.revalidator ??= createRevalidator({
  enabled: !isBuild,
  url: process.env.WEB_URL,
  secret,
}));
```

A Payload CMS is a Next.js app, and `next build` loads its config with this file. Without the `isBuild` check the build stops when its environment has no secret or no `WEB_URL`. During the build the revalidator is off, so a write in the build sends nothing.

Next.js bundles `instrumentation.ts` and the routes apart, so each has a copy of this file. Without `globalThis` a shutdown handler in `instrumentation.ts` would flush a second, empty revalidator: `flush()` gives `true` at once, and the changes of the routes are lost. With several revalidators, for example one for each web app, give each one a name of its own on `globalThis`. Under one name the second file gets the first revalidator, and its own `url` is ignored. A shutdown flushes all of them at the same time.

Leave `secret` out only when the receiver uses `allowUnsigned: true`.

The receiver reads the secret when a request comes, in `app/api/revalidate/route.ts`:

```ts
import { createRevalidateHandler } from "@nexload-sdk/payload-revalidate/next";

let handler: ReturnType<typeof createRevalidateHandler> | undefined;

// `next build` loads this file, so the secret is read when the first request comes.
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.WEB_REVALIDATION_SECRET;

  if (!secret) throw new Error("WEB_REVALIDATION_SECRET is required");

  handler ??= createRevalidateHandler({ secret });

  return handler(request);
}
```

- `next build` loads the route file. A throw or `createRevalidateHandler({ secret })` at the top of the file stops the build when its environment has no secret.
- A server without the secret answers `500` and changes nothing, and the CMS logs the failed request.
- `createRevalidateHandler({ allowUnsigned: true })` reads no secret, so it can be the export: `export const POST = createRevalidateHandler({ allowUnsigned: true });`.

### Signed Mode Verification Details

- Sender signs `` `${timestamp}.${rawBody}` `` using HMAC-SHA256 encoded as base64url (no padding) in `x-revalidate-signature` (`SIGNATURE_HEADER`) alongside Unix seconds in `x-revalidate-timestamp` (`TIMESTAMP_HEADER`).
- In signed mode only (`secret` set), receiver checks `verifyRevalidateRequest` using `timingSafeEqual` across UTF-8 buffers of the base64url digests.
- Sender uses `fetch(..., { redirect: "manual" })` so proxy/host redirects are never followed silently (`3xx` fails as non-retryable and logs `revalidate.request.failed`).

## Secret Rotation with Arrays

During zero-downtime key rotation, configure the receiver with an array of valid non-empty secrets (`secret: [newSecret, oldSecret]`):

1. Deploy the Next.js receiver with `secret: [newSecret, oldSecret]`. `verifyRevalidateRequest` evaluates every key in the array and returns `true` if any key matches via `timingSafeEqual`.
2. Switch the Payload CMS sender (`WEB_REVALIDATION_SECRET`) to `newSecret`.
3. Remove `oldSecret` from the receiver once the old key is no longer in flight.

Passing an empty array (`[]`) or an array containing empty/non-string entries throws `TypeError` when the handler is created.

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
| Dynamic path pattern | `/shop/[slug]` needs `type: "page" \| "layout"` | Sender drops it in hooks and `enqueue()` or rejects in `send()`. |
| Transaction limit (only without `afterCommitPlugin()`) | `5000` ms | The batch is dropped with `revalidate.batch.dropped`, `reason: "transaction_open"`. |
| Waiting targets | `50,000` | The oldest are dropped with `revalidate.batch.dropped`, `reason: "queue_full"`. |
| Remembered expired tags | `1,000` for one process | The oldest is forgotten; a later `"max"` on it can show an entry from before the expiry. |
| Reading side (Next.js) | `128` tags in one `cacheTag()` call, `256` characters in one tag | Next.js leaves out the others with a warning. |

Atomic validation: a batch with even one invalid target is rejected by the receiver with `400` and triggers zero `revalidateTag` or `revalidatePath` calls.

## Runtime Constraints

- **Sender (`.`):** Node.js (`^22.23.5 || ^24.22.3 || >=26.13.1`), ESM only, never imports `next` or `next/*`.
- **Receiver (`./next`):** Next.js App Router Node.js runtime (`next/cache`). Do not export `runtime = "edge"`. Keep the route out of the `matcher` of `proxy.ts`: redirects are not followed.

## Limitations (from README)

- **Pruned versions:** The tags of a published version that `maxPerDoc` has deleted are lost. The hook warns with `revalidate.version.pruned`.
- **`localizeStatus` collections:** `_status` reaches the hooks as a string for a normal single-locale request (localized fields are flattened) and as a per-locale map when the request locale is `"all"`. A custom `isPublic` must handle both shapes (string: compare to `"published"`; map: check the locale(s) you care about). It is not guaranteed that the hook finds the right snapshots and the last published version there. A tag with the `id` alone does not help, because a write without a public snapshot sends nothing. After you unpublish, or publish a renamed draft, in such a collection, send the old targets yourself: `enqueue(req, { tags, expire })` inside the transaction, or `send()` after its commit.
- **`timestamps: false`:** The hook compares `updatedAt` to tell a draft save from an unpublish. Without it, a draft save of an unpublished document sends its old targets.
- **No durable delivery:** What waits lives in memory. Check the result of `flush()` before a process ends.
- **One target:** Each `createRevalidator` posts to a single `url`. Create one for each web app, each under its own name on `globalThis`.
- **5 seconds without `afterCommitPlugin()`:** A batch whose transaction stays open for more than 5 seconds after the hook ran is dropped with `revalidate.batch.dropped`. Sending early could fill the cache with data from before the commit. Install the plugin.
