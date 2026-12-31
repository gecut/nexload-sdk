# Server and worker API

Source of truth: `packages/payment/README.md` and `packages/payment/src/server/`.

## `createPaymentServer(options)` — `@nexload-sdk/payment/server`

| Option | Default | Meaning |
| --- | --- | --- |
| `cms` | required | Operations client for `paymentContract`, sending the service token. |
| `sealPrivateKeys` | required | PKCS#8 PEM strings, or `{ pem, kid }`. List old keys after the new one during rotation. |
| `callbackUrl` | required | Absolute. Each attempt returns to `<callbackUrl>/<attemptId>`. |
| `resultUrl` | required | Absolute. Browser lands here after a callback. |
| `adapters` | required | `zibalAdapter`, `snapppayAdapter({ category?, commissionType? })`, `mockAdapter()` from `./server/adapters`, or your own. One type twice throws. |
| `logger` | required | `@nexload-sdk/logger` logger. |
| `serviceToken` | none | Only for `handleConnectionTest`. At least 32 characters, the token that CMS has. |
| `fetch` | global | Fetch handed to adapters. |
| `credentialsTtlMs` | 60 s | In-memory credentials cache. |
| `adapterTimeoutMs` | 15 s | Deadline for a provider `request`, `verify`, `inquiry` or task, and for reading a callback. |
| `eligibilityTimeoutMs` | 5 s | Deadline for eligibility while listing. |
| `cmsTimeoutMs` | 10 s | Deadline for each call to CMS, else `CMS_TIMEOUT`. CMS may still have done it. `handleCallback` answers `pending` instead. |

A timeout that a timer cannot hold throws a `RangeError` at creation.

## `PaymentServer` methods

| Method | Returns |
| --- | --- |
| `listMethods({ invoiceId, ownerId, customer? })` | `{ invoice, methods }`; each method has `methodId`, `type`, `title`, `payable`, `adjustment`, `mode` and `available` (false when no adapter is registered for the type, or the provider's eligibility check said no, failed or timed out). `adjustment.amount` is negative for a discount. `eligibility` (`title?`, `description?`, `reason?`) is there when the provider said something. |
| `start({ invoiceId, methodId, ownerId, idempotencyKey, expectedPayable, customer? })` | `{ kind: "redirect", attemptId, redirect }` / `{ kind: "card-to-card", attemptId, card: { number, holderName, bankName }, payable }` / `{ kind: "awaiting-review", attemptId, payable }` |
| `handleCallback(attemptId, request)` | `Response`, `303` to `resultUrl` with `attemptId`, `status` and, for a payment that the invoice did not take, `late=1`. The body may have at most 64 KiB. |
| `submitCardToCard({ attemptId, ownerId, trackingCode, payerCardLast4, paidAt, receiptId? })` | `{ status }` |
| `withdrawCardToCard({ attemptId, ownerId })` | `{ status }` |
| `testConnection({ type, mode, sealedCredentials })` | `{ status: "ok" \| "failed" \| "unknown", code?, message? }`. Never throws. |
| `handleConnectionTest(request)` | `Response`: 200 with that result, 400, 401, or 503 without `serviceToken`. POST from CMS only. |
| `worker({ intervalMs?, leaseMs?, runPass? })` | `{ start(), tick(), stop({ timeoutMs?, signal? }), status() }`; nothing runs before `start()` |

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

- Asks the provider about open attempts: `inquiry` when the adapter has it, else `verify`. An inquiry does not move the attempt.
- Window: `verifyDeadlineMs` from the last redirect, plus 5 minutes. After it, an attempt that nobody returned from ends: `expired` when `inquiry` says `pending`, `failed` with `VERIFY_WINDOW_MISSED` when the adapter has no `inquiry`. A `verifying` attempt is asked again with a delay that doubles up to 6 h, until the answer is final.
- An ended attempt that a callback asked about later is asked too, so a late payment is found.
- Providers run side by side, 5 attempts each at a time. After 3 timeouts in a row the rest of that provider waits for a later pass.
- Runs provider tasks `deliver`, `cancel`, `update`. A claim takes `leaseMs / (adapterTimeoutMs + cmsTimeoutMs) - 1` tasks (3 with the defaults, at most 20). Reports are checked against the claim time, so an overlapping worker cannot report twice.
- Task retry: `2^tries × 30 s`, fails at the fifth try. A task that the provider accepted (`pending`) is polled until its answer is final, at most 6 h apart. 20 claims without a report: `REPORT_MISSING`.
- `intervalMs` defaults to the smallest adapter `reconcileAfterMs`, at least 30 s. A full pass that made progress is followed at once. `leaseMs` defaults to twice the sum of the two timeouts, at least 120 s, and must be longer than the sum.
- `status()` → `{ state, runningSince, lastPass: { startedAt, durationMs, outcome, more } | null }`.
- `stop({ timeoutMs })` starts no new provider call. At the limit it cuts off inquiries only; claimed tasks run again after their lease.
- Expires gateway attempts left `created` past `attemptTtlMs`. Card-to-card attempts never expire this way.

## Log events worth alerting on

| Event | Level | Meaning |
| --- | --- | --- |
| `payment.attempt.unresolved` | error | One line per pass with `count`, `attemptIds`, `providers` and `oldestAgeMs` of the attempts still open 24 h past their verify deadline. |
| `payment.attempt.verify_window_missed` | error | No callback and no verify came within the window. |
| `payment.attempt.adapter_missing` | error | Open attempt whose type has no adapter on this API. Register it. |
| `payment.method.adapter_missing` | warn | CMS lists methods whose type has no adapter here. |
| `payment.provider.verified_amount_missing` | error | Adapter returned success without `verifiedAmount`; treated as retryable. |
| `payment.provider.result_invalid` | error | Adapter returned a field of the wrong type; `fields` names it. |
| `payment.provider.task_blocked` | error | The provider accepted a task, but its adapter or credentials are gone. |
| `payment.provider.amount_mismatched` | error | SnappPay settled a purchase with another amount than ours. Not recorded, not cancelled: check it in the SnappPay panel. |
| `payment.provider.order_mismatched` | error | Zibal names another order for a payment. Not recorded. |
| `payment.connection.tested` | info, warn when not `ok` | An admin tested credentials. |
| `payment.callback.authority_missing` | warn | Callback without an authority; nothing changed. |
| `payment.callback.authority_mismatched` | error | Callback for another authority; nothing changed. |
| `payment.reconcile.failed`, `payment.tasks.failed` | error | The pass could not reach CMS. |
| `payment.worker.slow`, `payment.worker.stop_timed_out` | warn | A pass runs longer than the lease; `stop()` gave up waiting. |

CMS logs its own events, such as `payment.task.paid_attempt_cancelled`: see the package README.
