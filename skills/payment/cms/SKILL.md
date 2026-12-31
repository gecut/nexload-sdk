---
name: payment-cms
description: "Use when wiring the Payload CMS side of @nexload-sdk/payment: paymentPlugin options and seal keys, createInvoice, cancelInvoice, markDelivered, payment event handlers, card-to-card receipts, admin refunds, the two payment jobs, or an invoice that never becomes paid. Not for API routes (payment-api) or adapters (payment-adapter)."
metadata:
  package: "@nexload-sdk/payment"
  audience: consumer
---

# Payment CMS

## Purpose

Make Payload the single owner of payment state. CMS stores methods, invoices, attempts, verifications, refunds, tasks and events, and never talks to a provider. Its only outbound request is the connection test, to your own API, when `connectionTest` is set. Provider traffic belongs to the API service (`payment-api`).

## Decision flow

```
1. Keys        openssl X25519 pair (see the seal skill) → NEXLOAD_SEAL_PUBLIC_KEY (PEM) to CMS env;
               NEXLOAD_SEAL_PRIVATE_KEY to API env only. PAYMENT_SERVICE_TOKEN (≥32 chars) to both.
2. Database    SQL adapter (Postgres / SQLite). MongoDB → stop and tell the user: unsupported.
               Transactions are required: transactionOptions: {} on SQLite, never `false` on
               Postgres. Without them the plugin stops Payload at init with a TypeError.
3. Plugin      paymentPlugin({ sealPublicKey, serviceToken, ownerCollection, isAdmin, methodTypes,
               cardToCard?, receiptUploadCollection?, connectionTest?, events?, schedules? }) from "@nexload-sdk/payment/payload".
4. Migration   Postgres with migrations → generate one now, and one after each upgrade.
5. Sell        createInvoice(req, ...) inside the transaction that creates the order.
6. React       events.onInvoicePaid (idempotent) fulfils the order.
7. Schedule    `schedules` of the plugin plus jobs.autoRun, or queue REDISPATCH_TASK_SLUG and
               REVIEW_OVERDUE_TASK_SLUG yourself.
8. Deliver     BNPL that settles on delivery → markDelivered(req, invoiceId, ...).
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| Putting `NEXLOAD_SEAL_PRIVATE_KEY` in the CMS env | CMS gets only `sealPublicKey` (SPKI PEM string). The private key lives only in API. |
| Calling a provider, or `fetch`, from a Payload hook | CMS never talks to a provider. Queue work; the API worker runs it. |
| Creating the invoice after the order commits | `createInvoice(req, ...)` with the same `req`, inside the order's transaction. |
| Sending `items` that do not add up | Sum of `quantity × unitPrice` must equal `amount`, or `ITEMS_SUM_MISMATCH`. |
| Plain numbers for prices | `money(value, "IRT" | "IRR")` from `@nexload-sdk/persian`, always. |
| A handler that fulfils twice on redelivery | Events are at-least-once. Key fulfilment on `invoiceId` and make it idempotent. |
| Throwing in a handler to "undo" the payment | A failing handler never rolls back payment state. The event stays undispatched with `lastError` and the job retries it. |
| Personal data or a secret in the text of an error that a handler throws | `lastError` stores the text and every payment admin can read it. Only the values of a failed query are cut. |
| `isAdmin: () => true` or any signed-in user | A real role check, or `(req) => defaultAdminPanelUserAccess({ req })` from `payload` when staff have their own collection. It gates refunds, card review and task retry. |
| Trusting `ownerId` from the request body for card-to-card | `ownerId` comes from the authenticated session, on the API side. |
| Letting non-admins update or delete receipts | The plugin guards only `read` on `receiptUploadCollection`. Keep `update` and `delete` admin-only. |
| Expecting the plugin to run jobs | It registers two tasks. Set `schedules` (this needs a migration) and run the queue, or queue them yourself. Without the redispatch job a failed handler is never tried again. |
| Refunding by hand on `onInvoicePaidLate` or `AMOUNT_MISMATCH` without a look at `cancelQueued` | `true`: the engine cancels at the provider, so give nothing back. `false`: the refund is yours. |
| Refunding by hand right after `onTaskFailed` | Check at the provider first: a call whose answer was lost can have worked. Then retry in the panel or refund by hand, never both. |
| Slow work in a handler | The customer's browser waits up to 3 s for each event. Queue the slow part. |
| Creating an enabled method in a seed or a test without `credentialsInput` | Refused with 422 (`INVALID_CREDENTIALS`, reason `missing`). Pass `credentialsInput`, or `isEnabled: false`. A copy never has credentials. |
| Editing mode or credentials of a method that customers use | Create a new method and disable the old one. Open payments are verified with the credentials of their method. |
| A provider refund after a manual one | Refused: `REFUND_NOT_SUPPORTED`, reason `prior-manual-refund`, also for a retry. Refund the rest manually. Provider first, manual after it works. |
| `connectionTest: { url }` with the public address of the shop, or a relative path | An absolute address that CMS can reach, best an internal one. The route on API is `handleConnectionTest`, with the same `serviceToken`. |
| The button "Test connection" does not show | Run `payload generate:importmap`; the type must be one that can test (`zibal`, `snapppay`, or your own with `testConnection`). |
| New credentials because a test said `unknown` | `unknown` is about the connection or the set-up. Read the code. Only `failed` is about the credentials. |
| A fee (`adjustmentPercent` above 0) on `snapppay` | Refused, SnappPay forbids it. A discount works. |
| Two invoice lines with one item id | Give each line its own id, or a partial provider refund is `REFUND_NOT_SUPPORTED`. |
| `paymentPlugin` before the plugin that adds the receipt collection | The collection must exist first, or the build throws a `TypeError`. |
| Following a payment with collection hooks on `payment-attempts` | They do not run when an attempt is verified, paid or ended. Use `events`. |
| Re-registering a handler later to catch up | An event with no handler is marked dispatched. Old events are not replayed. |

## Invoices

- `createInvoice(req, { ref: { type, id }, owner, amount, items?, expiresAt? })`. `owner` is a document id in `ownerCollection`, as a string or a number. No guest checkout.
- `cancelInvoice(req, id)` works only on an open invoice (`INVOICE_NOT_OPEN` otherwise). It also cancels card-to-card attempts that were not submitted. A customer at a provider can still pay; that comes as `onInvoicePaidLate`.
- In an after-commit callback, call `cancelInvoice` and `markDelivered` with a new request (`createLocalReq({}, payload)`), not with the one of the commit: they reject with a `TransactionEndedError` when the transaction of the request has ended.
- `ref.id` is stored as `ref.refId`; item `id` as `itemId`. Query with those names.
- The payable amount is per method: `adjustmentPercent` (two decimals, `-100 < x <= 100`) then rounding to `roundingStep` (default `money(1, "IRT")`). A negative percent is a discount.
- `blockWhileVerifying: true` refuses a second payment while the first one is being verified.

## Card-to-card

- `cardToCard: { enabled: true }` plus `receiptUploadCollection` for receipts. An admin creates a `card-to-card` method with cards and an optional `reviewDeadlineHours`.
- The customer uploads a receipt to the host's own collection. The host must bind each upload to the uploading session; an unclaimed receipt can be claimed by the first submitter.
- At submit, CMS claims the receipt (`paymentOwner`). Linked receipts are readable only by their owner and admins (single doc 404, file 403).
- Approval is refused if a gateway already paid the invoice. Card-to-card attempts never expire by `attemptTtlMs`.
- A transfer reported after the invoice was paid another way or cancelled is `INVALID_TRANSITION` and is stored nowhere. Alert on the `payment.card_to_card.submitted_late` warning of CMS (`attemptId`, `invoiceId`, `invoiceStatus`) and give the money back by hand.

## Credentials

Admins enter provider credentials on a payment method. The browser validates them against the adapter's schema and seals them under purpose `nexload:payment` (`@nexload-sdk/seal`); CMS stores only the sealed token. With `connectionTest: { url }` the admin can check them with a button before the save: CMS sends the sealed token to API, which asks the provider. A credentials schema that cannot be converted to JSON Schema makes the config build throw: that is an adapter problem (`payment-adapter`), not a CMS one.

## Reference routing

- [Plugin and invoice API](references/plugin-api.md): every option and default, collections, events, error codes, jobs.

## Verification

Create an invoice in a test, start a payment with the `mock` adapter through the API, and check that the invoice ends `paid`, exactly one `payment-verifications` row has a `successKey`, and `onInvoicePaid` ran once. Then make the handler throw and confirm the invoice stays `paid` and the redispatch job delivers the event.
