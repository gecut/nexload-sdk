# Plugin and invoice API

Source of truth: `packages/payment/README.md` and `packages/payment/src/payload/`. Check the installed version's exports before relying on a name.

## `paymentPlugin(options)` — `@nexload-sdk/payment/payload`

| Option | Required | Default | Meaning |
| --- | --- | --- | --- |
| `sealPublicKey` | yes | none | SPKI PEM public key. `TypeError` when it is not one. Sealed under purpose `nexload:payment`. |
| `serviceToken` | yes | none | At least 32 characters. API sends `Authorization: Bearer <token>`. |
| `ownerCollection` | yes | none | Collection that owns invoices. |
| `isAdmin` | yes | none | `(req) => boolean`. Payment admin check. |
| `methodTypes` | yes | none | Adapter descriptors (`mockDescriptor`, your own). `card-to-card` is reserved; duplicates throw. |
| `cardToCard` | no | `{ enabled: false }` | Enables the `card-to-card` method type. |
| `receiptUploadCollection` | no | none | Upload collection for receipts. Adds hidden `paymentOwner` to it. |
| `roundingStep` | no | `money(1, "IRT")` | Payable rounding step. |
| `attemptTtlMs` | no | 30 min | Gateway `created` attempts older than this expire. Not card-to-card. |
| `overdueDeliveryMs` | no | 7 days | Age for the "Delivery overdue" admin filter. |
| `events` | no | none | Host event handlers. |
| `logger` | no | root `@nexload-sdk/logger` | Child `payment.payload`. |

Adds collections `payment-methods`, `payment-invoices`, `payment-attempts`, `payment-verifications`, `payment-refunds`, `payment-tasks`, `payment-events`; mounts `paymentContract` under `/api/operations`; installs `afterCommitPlugin` (harmless if already installed).

## Invoice functions

| Function | Throws |
| --- | --- |
| `createInvoice(req, { ref, owner, amount, items?, expiresAt? })` | `ITEMS_SUM_MISMATCH` |
| `cancelInvoice(req, id)` | `INVOICE_NOT_OPEN` |
| `markDelivered(req, invoiceId, { deliveredAt, invoiceNumber, products })` | `DELIVERY_NOT_PENDING`, `TypeError` on bad input |

## Events

Handler signature: `({ name, invoiceId, payload }, req)`.

`onInvoicePaid`, `onInvoicePaidLate`, `onInvoiceRefunded`, `onInvoicePartiallyRefunded`, `onInvoiceDelivered`, `onAttemptFailed`, `onCardToCardSubmitted`, `onCardToCardRejected`, `onCardToCardReviewOverdue` (once per attempt), `onTaskFailed` (any task kind; payload carries `kind`).

`onInvoicePaidLate` means a provider-verified payment arrived after the invoice closed (paid another way, cancelled or expired). The money is real: refund it or honour it.

## Jobs (host schedules)

| Task slug | Behaviour |
| --- | --- |
| `payment-redispatch-events` | Events undispatched > 60 s, 50 per run, fewest tries first; a failing event waits 60 s before the next try. |
| `payment-card-review-overdue` | Writes `onCardToCardReviewOverdue` once per attempt past `reviewDeadlineHours`. |

```ts
await payload.jobs.queue({ task: "payment-redispatch-events", input: {} });
await payload.jobs.queue({ task: "payment-card-review-overdue", input: {} });
await payload.jobs.run();
```

## Refunds (admin panel)

- Manual refunds: any method type.
- Provider refunds: descriptor capability `cancel` (full) or `update` (partial), else `REFUND_NOT_SUPPORTED` (400).
- `REFUND_EXCEEDS_PAID` (409) when the refunded total would pass the paid amount. Close the remainder with one closing refund.
- `ITEMS_SUM_MISMATCH` (400) when refund items do not add up.
- A partial provider update on an invoice with items is refused (`prior-refund-without-items`) if an earlier refund named no items.

## Storage notes

- SQL adapters only; conditional updates go through Payload's Drizzle instance.
- Generate a Postgres migration on first install and after each upgrade.
- Invoice `ref.id` → `ref.refId`, item `id` → `itemId`, method `logo` is a URL text field.
- Operation datetimes are UTC `Z` strings.
