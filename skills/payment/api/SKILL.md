---
name: payment-api
description: "Use when building or reviewing the API service of @nexload-sdk/payment: createPaymentServer, the operations client with the service token, listMethods and start routes, the provider callback route (GET and POST), web checkout with buildRedirectForm, card-to-card submit and withdraw, the reconciler and task worker (startWorker, tick), seal key rotation, PRICE_CHANGED or IDEMPOTENCY_CONFLICT, a callback that answers pending, or a payment stuck in verifying. Not for Payload plugin setup (payment-cms) or writing a gateway adapter (payment-adapter)."
metadata:
  package: "@nexload-sdk/payment"
  audience: consumer
---

# Payment API

## Purpose

Run the only service that talks to payment providers. It opens sealed credentials in memory, starts and verifies payments, and reaches CMS only through `paymentContract` operations. The package gives you a `PaymentServer`; you mount the routes in your own framework.

## Decision flow

```
1. Client      createOperationsClient({ baseURL: CMS_URL, basePath: "/api/operations",
               operations: paymentContract, baseInit: { headers: { Authorization: `Bearer ${token}` } } })
2. Server      createPaymentServer({ cms, sealPrivateKeys, callbackUrl, resultUrl, adapters, logger })
3. Routes      authenticate → ownerId from session → listMethods / start / handleCallback /
               submitCardToCard / withdrawCardToCard
4. Checkout    result.kind "redirect": GET → 303 Location; POST → buildRedirectForm(result.redirect)
5. Worker      payment.startWorker() once per deployment
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| Reading `ownerId` from the body or query | Take it from the authenticated session. The server trusts what you pass. |
| `start` without `expectedPayable` | Pass the `payable` the customer saw in `listMethods`. A changed price refuses with `PRICE_CHANGED`. |
| A new `idempotencyKey` on every click | One key per checkout attempt, reused on retry. The same key with another method is `IDEMPOTENCY_CONFLICT`. |
| Callback route that accepts only GET | Providers return with GET or POST. Mount both under `callbackUrl`, attempt id as the last segment. |
| Rendering the callback result yourself | `handleCallback` returns a `303` to `resultUrl` with `attemptId` and `status` (`paid`, `failed`, `cancelled`, `pending`, `error`). Show that page. |
| Treating `pending` as failed | `pending` means the outcome is unknown. The worker reconciles it; poll or show "checking". |
| Hand-built auto-submit form | `buildRedirectForm(redirect)`; it escapes every field. Add a CSP nonce or hash for its inline script. |
| No worker, or one per instance | Exactly one `startWorker()` per deployment. Without it stuck payments and refunds never finish. |
| Switching on `result.kind` with two cases | Three kinds: `redirect`, `card-to-card`, `awaiting-review`. |
| Logging a provider error or credentials | The engine logs adapter errors as `name` and `code` only. Do not log `start`/callback inputs that hold `nationalCode` or card data. |
| Dropping the old key on rotation | Keep old entries in `sealPrivateKeys` until admins re-enter credentials under the new key. |

## Errors

Calls throw `PaymentError` with `code` and a Persian `messageFa`. Narrow with `isPaymentError(error)` or `error instanceof PaymentError`; both work across entry points. Map codes to HTTP in your routes: `PRICE_CHANGED`, `IDEMPOTENCY_CONFLICT`, `INVALID_TRANSITION` → 409; `INVOICE_NOT_OPEN` → 409 or 410; `METHOD_UNAVAILABLE` → 400.

## Card-to-card

`start` returns `{ kind: "card-to-card", card, payable }`. The customer transfers, uploads a receipt to the host's upload collection, then you call `submitCardToCard({ attemptId, ownerId, trackingCode, payerCardLast4, paidAt, receiptId })`. `paidAt` is a UTC `Z` string. A repeated `start` after submit returns `awaiting-review` with no card. The package has no upload route: bind each uploaded receipt to the session that uploaded it.

## Never lose a confirmed payment

Verify runs synchronously in the callback. If verify throws, times out, or recording fails after a provider success, the attempt stays `verifying` and the worker asks the provider again. Nothing is recorded `failed` on an unknown outcome. Do not add your own retry or "mark failed" logic around `handleCallback`.

## Reference routing

- [Server and worker API](references/server-api.md): options, defaults, route sketch, worker behaviour, log events.

## Verification

With `mockAdapter()`: run start → callback for scenarios `paid`, `failed`, `cancelled`, `pending` and `mismatch`, and check the result page status and the CMS invoice state. Kill the CMS client between verify and record (scenario `paid`), then run `worker.tick()` and confirm the invoice becomes `paid` with one verification.
