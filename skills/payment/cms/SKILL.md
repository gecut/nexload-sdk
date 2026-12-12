---
name: payment-cms
description: "Use when wiring or reviewing the Payload CMS side of @nexload-sdk/payment: paymentPlugin options, seal keys and service token, createInvoice, cancelInvoice, markDelivered, payment event handlers, card-to-card setup and receipt access, refunds from the admin panel, the payment-redispatch-events and payment-card-review-overdue jobs, migrations, or an invoice that never becomes paid. Not for the API server or worker (payment-api) or writing a gateway adapter (payment-adapter)."
metadata:
  package: "@nexload-sdk/payment"
  audience: consumer
---

# Payment CMS

## Purpose

Make Payload the single owner of payment state. CMS stores methods, invoices, attempts, verifications, refunds, tasks and events, and never talks to a provider. Provider traffic belongs to the API service (`payment-api`).

## Decision flow

```
1. Keys        npx nexload-payment-keygen → PAYMENT_SEAL_PUBLIC_KEY + PAYMENT_SEAL_KEY_ID to CMS env;
               PAYMENT_SEAL_PRIVATE_KEY to API env only. PAYMENT_SERVICE_TOKEN (≥32 chars) to both.
2. Database    SQL adapter (Postgres / SQLite). MongoDB → stop and tell the user: unsupported.
3. Plugin      paymentPlugin({ sealPublicKey, serviceToken, ownerCollection, isAdmin, methodTypes,
               cardToCard?, receiptUploadCollection?, events? }) from "@nexload-sdk/payment/payload".
4. Migration   Postgres with migrations → generate one now (every payment-* collection is new).
5. Sell        createInvoice(req, ...) inside the transaction that creates the order.
6. React       events.onInvoicePaid (idempotent) fulfils the order.
7. Schedule    payment-redispatch-events and payment-card-review-overdue with Payload jobs.
8. Deliver     BNPL that settles on delivery → markDelivered(req, invoiceId, ...).
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| Putting `PAYMENT_SEAL_PRIVATE_KEY` in the CMS env | CMS gets only `sealPublicKey: { keyId, publicKey }`. The private key lives only in API. |
| Calling a provider, or `fetch`, from a Payload hook | CMS never makes outbound calls. Queue work; the API worker runs it. |
| Creating the invoice after the order commits | `createInvoice(req, ...)` with the same `req`, inside the order's transaction. |
| Sending `items` that do not add up | Sum of `quantity × unitPrice` must equal `amount`, or `ITEMS_SUM_MISMATCH`. |
| Plain numbers for prices | `money(value, "IRT" | "IRR")` from `@nexload-sdk/persian`, always. |
| A handler that fulfils twice on redelivery | Events are at-least-once. Key fulfilment on `invoiceId` and make it idempotent. |
| Throwing in a handler to "undo" the payment | A failing handler never rolls back payment state. The event stays undispatched with `lastError` and the job retries it. |
| `isAdmin: () => true` or any signed-in user | A real role check. It gates refunds, card review and task retry. |
| Trusting `ownerId` from the request body for card-to-card | `ownerId` comes from the authenticated session, on the API side. |
| Letting non-admins update or delete receipts | The plugin guards only `read` on `receiptUploadCollection`. Keep `update` and `delete` admin-only. |
| Expecting the plugin to run jobs | It registers two tasks but schedules neither. The host queues and runs them. |
| Re-registering a handler later to catch up | An event with no handler is marked dispatched. Old events are not replayed. |

## Invoices

- `createInvoice(req, { ref: { type, id }, owner, amount, items?, expiresAt? })`. `owner` is a document id in `ownerCollection`. No guest checkout.
- `cancelInvoice(req, id)` works only on an open invoice (`INVOICE_NOT_OPEN` otherwise).
- `ref.id` is stored as `ref.refId`; item `id` as `itemId`. Query with those names.
- The payable amount is per method: `adjustmentPercent` (two decimals, `-100 < x <= 100`) then rounding to `roundingStep` (default `money(1, "IRT")`).

## Card-to-card

- `cardToCard: { enabled: true }` plus `receiptUploadCollection` for receipts. An admin creates a `card-to-card` method with cards and an optional `reviewDeadlineHours`.
- The customer uploads a receipt to the host's own collection. The host must bind each upload to the uploading session; an unclaimed receipt can be claimed by the first submitter.
- At submit, CMS claims the receipt (`paymentOwner`). Linked receipts are readable only by their owner and admins (single doc 404, file 403).
- Approval is refused if a gateway already paid the invoice. Card-to-card attempts never expire by `attemptTtlMs`.

## Credentials

Admins enter provider credentials on a payment method. The browser validates them against the adapter's schema and seals them; CMS stores only the blob. A credentials schema that cannot be converted to JSON Schema makes the config build throw: that is an adapter problem (`payment-adapter`), not a CMS one.

## Reference routing

- [Plugin and invoice API](references/plugin-api.md): every option and default, collections, events, error codes, jobs.

## Verification

Create an invoice in a test, start a payment with the `mock` adapter through the API, and check that the invoice ends `paid`, exactly one `payment-verifications` row has a `successKey`, and `onInvoicePaid` ran once. Then make the handler throw and confirm the invoice stays `paid` and the redispatch job delivers the event.
