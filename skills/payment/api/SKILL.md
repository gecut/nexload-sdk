---
name: payment-api
description: "Use when building the API service of @nexload-sdk/payment: createPaymentServer, the operations client, listMethods/start/callback routes, buildRedirectForm, card-to-card submit, the worker, seal key rotation, PRICE_CHANGED, or a payment stuck in verifying. Not for the Payload plugin (payment-cms) or adapters (payment-adapter)."
metadata:
  package: "@nexload-sdk/payment"
  audience: consumer
---

# Payment API

## Purpose

Run the only service that talks to payment providers. It opens sealed credentials in memory, starts and verifies payments, and reaches CMS only through `paymentContract` operations. The package gives you a `PaymentServer`; you mount the routes in your own framework.

## Decision flow

```
1. Client      createOperationsClient({ baseURL: "https://cms.example/api", basePath: "/operations",
               operations: paymentContract, baseInit: { headers: { Authorization: `Bearer ${token}` } } })
2. Server      createPaymentServer({ cms, sealPrivateKeys, callbackUrl, resultUrl, adapters, logger })
               at startup, not inside a request
3. Routes      authenticate → ownerId from session → listMethods / start / handleCallback /
               submitCardToCard / withdrawCardToCard
4. Checkout    result.kind "redirect": GET → 303 Location; POST → buildRedirectForm(result.redirect)
5. Worker      payment.worker().start() once per deployment; status() in the health check;
               stop({ timeoutMs }) together with the HTTP server and the other workers
6. Test        optional: serviceToken + a POST route → payment.handleConnectionTest(request),
               for the button "Test connection" of the CMS panel
7. Host        idle timeout of the start and callback routes above 60 s
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| Reading `ownerId` from the body or query | Take it from the authenticated session. The server trusts what you pass. |
| `start` without `expectedPayable` | Pass the `payable` the customer saw in `listMethods`. A changed price refuses with `PRICE_CHANGED`. |
| A new `idempotencyKey` on every click | One key per checkout attempt. The same key with another method or amount is `IDEMPOTENCY_CONFLICT`. |
| Sending the same key for ever after a provider refused | `INVALID_TRANSITION` with `details.status` `failed`, `cancelled`, `expired` or `rejected` means that the attempt has ended: take a new key. After a network error, another error that is no `PaymentError`, or `CMS_TIMEOUT` keep the key. |
| A new key right after `GATEWAY_TIMEOUT`, `GATEWAY_ERROR` or `INVALID_TRANSITION` without `details.status` | Send the same key once more and read `details.status`: another start with this key can have a customer who paid. `INVALID_TRANSITION` without a status a second time: the attempt expired, take a new key. |
| Expecting the old redirect from a repeated `start` on a closed invoice | A repeated `start` passes the checks of a new one: `INVOICE_NOT_OPEN` or `INVOICE_EXPIRED`. Show the state of the invoice. |
| Starting again while the status is `verifying` or `paid` | Show the payment. A new key there makes a second payment. |
| `snapppay` is never `available` | Pass `customer: { mobile }` from the account of the customer to `listMethods` and `start`, and create the invoice with `items`. `eligibility.reason` says `MOBILE_REQUIRED` when the number is missing. |
| Dropping `eligibility.title` and `eligibility.description`, or rendering them as HTML | Show them next to the method, as text. SnappPay demands it. |
| A CSRF check, or a session, on the callback route | SnappPay comes back with a POST from another site, without the cookies of the customer. `handleCallback` needs neither. |
| `adapterTimeoutMs` 15 s with `snapppay` | A verify is up to six calls. Use `30_000`, and an idle timeout of 95 s. |
| `handleConnectionTest` behind the session of a customer, or without `serviceToken` | Only CMS calls it, with the service token. Without the option it answers 503. |
| Callback route that accepts only GET | Providers return with GET or POST. Mount both under `callbackUrl`, attempt id as the last segment. |
| Rendering the callback result yourself | `handleCallback` returns a `303` to `resultUrl` with `attemptId` and `status` (`paid`, `failed`, `cancelled`, `pending`, `error`). Show that page. `late=1` with `paid` means that the invoice did not take the money and a refund follows. |
| Fulfilling an order from the query of the result page | Anyone can change the query. Read the invoice, or use `onInvoicePaid` on CMS. |
| Default idle timeout on Bun (10 s) or a proxy (60 s) | A callback can take `2 × adapterTimeoutMs + 3 × cmsTimeoutMs`, 60 s by default. Call `server.timeout(request, 65)` on the start and callback routes. |
| Treating `pending` as failed | `pending` means the outcome is unknown. The worker reconciles it; poll or show "checking". |
| Hiding a negative `adjustment.amount`, or taking it for an error | It is a discount. Show it. |
| Hand-built auto-submit form | `buildRedirectForm(redirect)`; it escapes every field. Add a CSP nonce or hash for its inline script. |
| No worker, or one per instance | Exactly one `worker()` per deployment, and call `start()`. Without it stuck payments and refunds never finish. |
| `await a.stop(); await b.stop();` on SIGTERM | The waits add up. `await Promise.all([server.stop(), smsWorker.stop({ timeoutMs: 15_000 }), paymentWorker.stop({ timeoutMs: 15_000 })])`. The whole order, with the CMS side: [Shutdown order](https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md). |
| Failing readiness when `worker.status()` shows a failure | Report it as degraded. A restart of API does not bring CMS back. |
| Switching on `result.kind` with two cases | Three kinds: `redirect`, `card-to-card`, `awaiting-review`. |
| Logging a provider error or credentials | The engine logs adapter errors as `name` and `code` only. Do not log `start`/callback inputs that hold `nationalCode` or card data. |
| `@nexload-sdk/payload-operations` 2 in the application | `createOperationsClient` throws `Invalid operation leaf`. Update it to 3 together with `@nexload-sdk/payment`. |
| Dropping the old key on rotation | Keep old entries in `sealPrivateKeys` until admins re-enter credentials under the new key. |

## Errors

Calls throw `PaymentError` with `code` and a Persian `messageFa`. Narrow with `isPaymentError(error)` or `error instanceof PaymentError`; both work across entry points. Map codes to HTTP in your routes: `PRICE_CHANGED`, `IDEMPOTENCY_CONFLICT`, `INVALID_TRANSITION`, `METHOD_UNAVAILABLE`, `VERIFICATION_IN_PROGRESS` → 409; `INVOICE_NOT_OPEN` → 409 or 410; `CMS_TIMEOUT`, `GATEWAY_TIMEOUT` → 504. `details` is there only for what API found itself.

## Card-to-card

`start` returns `{ kind: "card-to-card", card, payable }`. The customer transfers, uploads a receipt to the host's upload collection, then you call `submitCardToCard({ attemptId, ownerId, trackingCode, payerCardLast4, paidAt, receiptId })`. `paidAt` is a UTC `Z` string. A repeated `start` after submit returns `awaiting-review` with no card. The package has no upload route: bind each uploaded receipt to the session that uploaded it.

## Never lose a confirmed payment

Verify runs synchronously in the callback. If verify throws, times out, or CMS does not answer after a provider success, the browser gets `pending` and the worker asks the provider again, also for an attempt that had already ended. Nothing is recorded `failed` on an unknown outcome. A payment that nobody made ends as `expired` 5 minutes after the provider's verify window. Do not add your own retry or "mark failed" logic around `handleCallback`.

## Reference routing

- [Server and worker API](references/server-api.md): options, defaults, route sketch, worker behaviour, log events.

## Verification

With `mockAdapter()`: run start → callback for scenarios `paid`, `failed`, `cancelled`, `pending` and `mismatch`, and check the result page status and the CMS invoice state. Kill the CMS client between verify and record (scenario `paid`), then run `worker.tick()` and confirm the invoice becomes `paid` with one verification.
