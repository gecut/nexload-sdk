# Plugin and invoice API

Source of truth: `packages/payment/README.md` and `packages/payment/src/payload/`. Check the installed version's exports before relying on a name.

## `paymentPlugin(options)` — `@nexload-sdk/payment/payload`

| Option | Required | Default | Meaning |
| --- | --- | --- | --- |
| `sealPublicKey` | yes | none | SPKI PEM public key. `TypeError` when it is not one. Sealed under purpose `nexload:payment`. |
| `serviceToken` | yes | none | At least 32 characters. API sends `Authorization: Bearer <token>`. |
| `ownerCollection` | yes | none | Collection that owns invoices. |
| `isAdmin` | yes | none | `(req) => boolean`. Payment admin check. |
| `methodTypes` | yes | none | Adapter descriptors (`zibalDescriptor`, `snapppayDescriptor`, `mockDescriptor`, your own). `card-to-card` is reserved; duplicates throw. |
| `cardToCard` | no | `{ enabled: false }` | Enables the `card-to-card` method type. |
| `receiptUploadCollection` | no | none | Upload collection for receipts. Adds hidden `paymentOwner` to it. Must be in the config before the plugin, else `TypeError`. |
| `roundingStep` | no | `money(1, "IRT")` | Payable rounding step. |
| `attemptTtlMs` | no | 30 min | Gateway `created` attempts older than this expire. Not card-to-card. |
| `overdueDeliveryMs` | no | 7 days | Age for the "Delivery overdue" admin filter. |
| `blockWhileVerifying` | no | `false` | A new payment is `VERIFICATION_IN_PROGRESS` while another one of the invoice is being verified. |
| `connectionTest` | no | none | `{ url }`, absolute: the `handleConnectionTest` route of API. Adds the button "Test connection" and `POST /api/payment-methods/test-connection` (payment admins). Needs `payload generate:importmap`, no migration. |
| `events` | no | none | Host event handlers. |
| `schedules` | no | none | `{ redispatchEvents?, reviewOverdue? }`, each a Payload `schedule` list. Adds the global `payload-jobs-stats` and `payload_jobs.meta`: needs a migration. |
| `onSettled` | no | none | Called after each payment operation, refused ones included. |
| `logFailures` | no | `true` | `false` needs `onSettled`. |
| `logger` | no | root `@nexload-sdk/logger` | Child `payment.payload`. |

Adds collections `payment-methods`, `payment-invoices`, `payment-attempts`, `payment-verifications`, `payment-refunds`, `payment-tasks`, `payment-events`; mounts `paymentContract` under `/operations` of Payload's API route; installs `afterCommitPlugin` (harmless if already installed).

## Invoice functions

| Function | Throws |
| --- | --- |
| `createInvoice(req, { ref, owner, amount, items?, expiresAt? })` | `ITEMS_SUM_MISMATCH` |
| `cancelInvoice(req, id)` | `INVOICE_NOT_OPEN` |
| `markDelivered(req, invoiceId, { deliveredAt, invoiceNumber, products })` | `DELIVERY_NOT_PENDING` (also after the provider cancelled the purchase), `TypeError` on bad input |

## Events

Handler signature: `({ name, invoiceId, payload }, req)`.

`onInvoicePaid`, `onInvoicePaidLate`, `onInvoiceRefunded`, `onInvoicePartiallyRefunded`, `onInvoiceDelivered`, `onAttemptFailed`, `onCardToCardSubmitted`, `onCardToCardRejected`, `onCardToCardReviewOverdue` (once per attempt), `onTaskFailed` (any task kind; payload carries `kind`).

Payloads that decide about money:

| Event | `payload` |
| --- | --- |
| `onInvoicePaidLate` | `attemptId`, `methodType`, `amount`, `invoiceStatus`, `cancelQueued`. The invoice was closed (paid another way, cancelled or expired). |
| `onAttemptFailed` | `attemptId`, `failureCode`; with `AMOUNT_MISMATCH` also `expectedAmount`, `verifiedAmount`, `cancelQueued`. Comes once for an attempt that had already ended, too. |
| `onTaskFailed` | `taskId`, `kind`, `attemptId`, `tries`, `error`, `refundId?` |

- `cancelQueued: true`: the engine asks the provider to cancel. Give nothing back, unless `onTaskFailed` with the kind `cancel` comes for that attempt and the provider confirms that the cancel did not take effect.
- `cancelQueued: false`: the engine does nothing. Refund it yourself.
- After `onTaskFailed` always check at the provider first. `REPORT_MISSING`, `GATEWAY_TIMEOUT`, `GATEWAY_ERROR` and `PENDING` do not say whether the work was done, and `error` names only the last try.
- No `onTaskFailed`: `PURCHASE_CANCELLED` (delivery of a cancelled purchase) and `PAYMENT_CONFIRMED` (cancel of a wrong amount after the right one was paid). An abandoned attempt that expires writes no event.

Waits: 3 s per handler inside the operation, 30 s in the job. A longer handler goes on; in the job it counts as a failed try.

## Jobs

| Task slug | Behaviour |
| --- | --- |
| `payment-redispatch-events` (`REDISPATCH_TASK_SLUG`) | Events that are due, 50 per run, fewest tries first. A failing event waits 1 minute, then twice as long each time, up to an hour; it is never given up. |
| `payment-card-review-overdue` (`REVIEW_OVERDUE_TASK_SLUG`) | Writes `onCardToCardReviewOverdue` once per attempt past `reviewDeadlineHours`. |

```ts
jobs: { autoRun: [{ cron: "* * * * *", queue: "payments" }] },
// in paymentPlugin({ ... })
schedules: {
  redispatchEvents: [{ cron: "* * * * *", queue: "payments" }],
  reviewOverdue: [{ cron: "*/10 * * * *", queue: "payments" }],
},
```

Without `schedules`: `payload.jobs.queue({ task: REDISPATCH_TASK_SLUG, input: {} })`, then `payload.jobs.run()`. An external cron that calls `/api/payload-jobs/run` needs `jobs.access.run` with a secret; by default only users of the admin panel may call it.

## Refunds (admin panel)

- Manual refunds: any method type.
- Provider refunds: descriptor capability `cancel` (full) or `update` (partial), else `REFUND_NOT_SUPPORTED` (400).
- One provider refund of an invoice at a time: `REFUND_IN_PROGRESS` (409) for a second one and for the retry of a failed one. Manual refunds are still accepted, but no refund in the provider's own panel until the queued task has ended: it still sends the total from before.
- `POST /api/payment-invoices/:id/refund` takes an optional `idempotencyKey` (1 to 200 characters, else `INVALID_IDEMPOTENCY_KEY`). The same request answers the first refund as it stands now, also when it failed; another one is `IDEMPOTENCY_CONFLICT`.
- After a manual refund no provider refund and no retry: `REFUND_NOT_SUPPORTED` with `reason: "prior-manual-refund"`. The engine cannot know the total that the provider has now. Refund the rest manually.
- `REFUND_EXCEEDS_PAID` (409) when the refunded total would pass the paid amount. Close the remainder with one closing refund.
- `ITEMS_SUM_MISMATCH` (400) when refund items do not add up.
- A partial provider refund is refused (`REFUND_NOT_SUPPORTED`) if the invoice repeats an item id (`reason: "repeated-item-ids"`).

## Storage notes

- SQL adapters only, with transactions: `transactionOptions: {}` on `sqliteAdapter`, not `false` on `postgresAdapter`. Otherwise a `TypeError` at init names the setting. With them SQLite needs a file or `file::memory:?cache=shared`, not `:memory:`, and parallel writes can fail with `SQLITE_BUSY`.
- Generate a Postgres migration on first install and after each upgrade.
- Payload accepts up to 20 MiB per upload. Set a smaller `upload.limits.fileSize` for receipts.
- Invoice `ref.id` → `ref.refId`, item `id` → `itemId`, method `logo` is a URL text field.
- Operation datetimes are UTC `Z` strings.
