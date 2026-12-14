# Server and worker API

Source of truth: `packages/payment/README.md` and `packages/payment/src/server/`.

## `createPaymentServer(options)` — `@nexload-sdk/payment/server`

| Option | Default | Meaning |
| --- | --- | --- |
| `cms` | required | Operations client for `paymentContract`, sending the service token. |
| `sealPrivateKeys` | required | PKCS#8 PEM strings, or `{ pem, kid }`. List old keys after the new one during rotation. |
| `callbackUrl` | required | Absolute. Each attempt returns to `<callbackUrl>/<attemptId>`. |
| `resultUrl` | required | Absolute. Browser lands here after a callback. |
| `adapters` | required | `mockAdapter()` from `./server/adapters`, or your own. One type twice throws. |
| `logger` | required | `@nexload-sdk/logger` logger. |
| `fetch` | global | Fetch handed to adapters. |
| `credentialsTtlMs` | 60 s | In-memory credentials cache. |
| `adapterTimeoutMs` | 15 s | Deadline for provider `request` and `verify`. |
| `eligibilityTimeoutMs` | 5 s | Deadline for eligibility while listing. |

## `PaymentServer` methods

| Method | Returns |
| --- | --- |
| `listMethods({ invoiceId, ownerId, customer? })` | `{ invoice, methods }`; each method has `methodId`, `type`, `title`, `payable`, `adjustment`, `mode` and `available` (false when the provider's eligibility check said no, failed or timed out). |
| `start({ invoiceId, methodId, ownerId, idempotencyKey, expectedPayable, customer? })` | `{ kind: "redirect", attemptId, redirect }` / `{ kind: "card-to-card", attemptId, card: { number, holderName, bankName }, payable }` / `{ kind: "awaiting-review", attemptId, payable }` |
| `handleCallback(attemptId, request)` | `Response`, `303` to `resultUrl` |
| `submitCardToCard({ attemptId, ownerId, trackingCode, payerCardLast4, paidAt, receiptId? })` | `{ status }` |
| `withdrawCardToCard({ attemptId, ownerId })` | `{ status }` |
| `worker({ intervalMs?, leaseMs? })` | `{ start(), tick(), stop() }`; nothing runs before `start()` |

`redirect` is `{ method: "GET", url }` or `{ method: "POST", url, fields }`. `customer` is `{ mobile, nationalCode? }`, used by adapters with an eligibility check (BNPL); it is never sent to CMS. Hide or disable methods with `available: false`.

## Route sketch (framework-neutral)

```ts
// GET  /payment/invoices/:invoiceId/methods
const { invoice, methods } = await payment.listMethods({ invoiceId, ownerId: session.userId });

// POST /payment/invoices/:invoiceId/start
const result = await payment.start({ invoiceId, methodId, ownerId: session.userId, idempotencyKey, expectedPayable });
if (result.kind === "redirect") {
  if (result.redirect.method === "GET") return Response.redirect(result.redirect.url, 303);
  return new Response(buildRedirectForm(result.redirect), { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// GET and POST /payment/callback/:attemptId   (must sit under callbackUrl)
return payment.handleCallback(attemptId, request);
```

## Worker

- Reconciles attempts stuck in `redirected` or `verifying`: `inquiry` when the adapter has it, else `verify`.
- A `redirected` attempt with no `inquiry` past its verify window is marked `failed` (`VERIFY_WINDOW_MISSED`) without a provider call. A `verifying` attempt always gets one more verify.
- Runs provider tasks `deliver`, `cancel`, `update`, `refund`. Reports are checked against the claim time, so an overlapping worker cannot report twice.
- Task retry: backoff `2^tries × 30 s` from last update, at most 5 tries. A backed-off task keeps its claim until the lease (`leaseMs`, 120 s) ends.
- `intervalMs` defaults to the smallest adapter `reconcileAfterMs`, floored at 30 s.
- Expires gateway attempts left `created` past `attemptTtlMs`. Card-to-card attempts never expire this way.

## Log events worth alerting on

| Event | Level | Meaning |
| --- | --- | --- |
| `payment.attempt.unresolved` | error | Attempt still unresolved 24 h past its verify deadline. |
| `payment.attempt.method_missing` | error | Stuck attempt whose method was deleted (CMS). Needs an admin. |
| `payment.attempt.adapter_missing` | error | Stuck attempt whose type has no adapter on this API. Register it. |
| `payment.provider.verified_amount_missing` | error | Adapter returned success without `verifiedAmount`; treated as retryable. |
| `payment.attempt.paid_after_end` | warn | Provider success arrived for an attempt that had already ended; it was settled. |
