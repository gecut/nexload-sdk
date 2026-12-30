---
"@nexload-sdk/payment": minor
---

New columns for `@nexload-sdk/payment` on CMS, and no document locks on the collections that the engine writes. This 0.x minor contains breaking changes. Run a migration in two steps, and deploy CMS and API in any order.

**New columns.** `payload migrate:create` writes them. No data migration is needed: old rows have a meaning.

| Table | Column | Index | In rows from before |
| --- | --- | --- | --- |
| `payment_attempts` | `next_reconcile_at timestamp(3) with time zone` | `payment_attempts_next_reconcile_at_idx` | null: an open attempt is asked about once `updated_at` is older than `reconcileAfterMs` of its adapter; an ended one is not |
| `payment_attempts` | `redirected_at timestamp(3) with time zone` | – | null: the time to pay counts from `expires_at` |
| `payment_attempts` | `reconcile_tries numeric DEFAULT 0` | – | 0 |
| `payment_attempts` | `method_snapshot_mode varchar` | – | null: the mode that the method has now |
| `payment_events` | `next_dispatch_at timestamp(3) with time zone` | `payment_events_next_dispatch_at_idx` | null: due once `updated_at` is older than 60 s |
| `payment_tasks` | `claims numeric DEFAULT 0`, `polls numeric DEFAULT 0` | – | 0 |
| `payment_refunds` | `idempotency_scope varchar` | `payment_refunds_idempotency_scope_idx`, unique | null: no key |

Open attempts from before the upgrade are picked up by the first pass of the worker.

**Locks.** Nobody edits these rows by hand, so `payment-invoices`, `payment-attempts`, `payment-verifications`, `payment-refunds`, `payment-tasks` and `payment-events` have `lockDocuments: false`. The generated migration therefore also drops six columns of `payload_locked_documents_rels`. A CMS of the old version reads them with each update. Once they are gone it cannot start or record a payment any more.

1. Generate the migration. Move each statement that drops something of `payload_locked_documents_rels` out of it, into a second migration.
2. Run the first one. The old CMS works with the new columns.
3. Start the new CMS. It works while the old columns are still there.
4. When the last old instance has stopped, run the second one:

```sql
ALTER TABLE "payload_locked_documents_rels"
  DROP COLUMN "payment_invoices_id",
  DROP COLUMN "payment_attempts_id",
  DROP COLUMN "payment_verifications_id",
  DROP COLUMN "payment_refunds_id",
  DROP COLUMN "payment_tasks_id",
  DROP COLUMN "payment_events_id";
```

On Postgres this drops their foreign keys and indexes too. Stop the old CMS before the migration if you want to run the whole of it at once. Each `CREATE INDEX` blocks writes to its table while it runs, so run the first migration in a quiet hour when `payment_attempts` is large.

**Order of CMS and API.** Any order works, and each payment is recorded once in between. Three things need both sides on the new version:

- the first method with a negative `adjustmentPercent`. Until then the list of methods of such an invoice fails, as before;
- `blockWhileVerifying`, because an old API reports the refusal as an unknown error;
- the end of abandoned attempts. With one old side they stay open, as before.

**Attempts that the old worker left `verifying`** are not ended by the engine, because a callback may have come for them. They are asked about with a delay that grows to 6 h. This is optional: when you have checked at the provider that nobody paid, you can end them by hand and stop the asking. On Postgres:

```sql
UPDATE payment_attempts SET status = 'expired', next_reconcile_at = NULL, updated_at = now()
WHERE status = 'verifying' AND reconcile_tries >= 10 AND created_at < now() - interval '30 days';
```

First settle each payment that the provider still holds: nobody asks about an ended attempt until its customer comes back. A success that is reported later is still recorded.

**Database and hooks**

| | Before | After |
| --- | --- | --- |
| A database adapter without transactions: SQLite without `transactionOptions`, Postgres with `transactionOptions: false` | ran, and a write that failed halfway could lose a payment or lock an invoice | Payload does not start: a `TypeError` at init names the setting to change |
| MongoDB, which was never supported | started, and failed at the first payment | Payload does not start: a `TypeError` at init |
| An error that was caught inside a transaction of the engine | the operation could look like a success after a rollback | the operation rejects |
| `cancelInvoice` and `markDelivered` in an after-commit callback, with the request of the commit | each write was stored on its own | reject with a `TransactionEndedError`. Call them with a new request: `createLocalReq({}, payload)` |
| Collection hooks that you add to `payment-attempts` | ran for every change | do not run when an attempt becomes `verifying`, `paid`, `failed`, `cancelled` or `expired`, or when its times or references change. For `redirected` they still run, and so do hooks on `payment-invoices`, `payment-refunds` and `payment-tasks` |
| Field hooks and versions that you add to these collections | saw each change | do not see the moves |

```ts
// before
sqliteAdapter({ client: { url } });
// after: turn transactions on; on Postgres leave out `transactionOptions: false`
sqliteAdapter({ client: { url }, transactionOptions: {} });
```

With transactions on, `:memory:` does not work on SQLite: use a file, or `file::memory:?cache=shared`. Writes in parallel can fail there with `SQLITE_BUSY`, so use Postgres in production.

```ts
// before: a hook on payment-attempts
hooks: { afterChange: [({ doc }) => doc.status === "failed" && notify(doc)] }
// after: an event
paymentPlugin({ events: { onAttemptFailed: ({ payload }) => notify(payload) } })
```

**Invoices and plugin options**

| | Before | After |
| --- | --- | --- |
| `createInvoice({ owner })` | a string, refused for a collection with numeric ids | a string or a number, stored as the collection needs it. `owner: order.customer` works without a conversion |
| `cancelInvoice` | left card-to-card attempts `created` for ever | cancels those that were not submitted. A card-to-card start at the same moment gives no card and is `INVOICE_NOT_OPEN` |
| `receiptUploadCollection` that is no collection | the submit of the customer failed | `TypeError` when the config is built. Add the collection before `paymentPlugin` |
| `roundingStep` below one unit of the invoice, such as 1 IRR for an IRT invoice | a `RangeError` for each method | counts as one unit |

**Payment methods in the admin panel**

| | Before | After |
| --- | --- | --- |
| Enabling a provider method without credentials, or duplicating an enabled one | allowed. The customer saw the method and each start failed | refused with 422 and a Persian message. Pass `credentialsInput` in seeds and tests that create an enabled method. A method that is enabled already stays editable |
| A refused credentials input | a `PaymentError`, which Payload shows as 500 "Something went wrong." | a Payload `APIError` (422) that names the wrong fields. The `PaymentError` is its `cause` |
| `instanceof` with an own subclass of `PaymentError` | true for each `PaymentError` | true for its own errors only |

New options of `paymentPlugin`: `blockWhileVerifying`, `schedules`, `onSettled` and `logFailures`. New exports of `./payload`: `REDISPATCH_TASK_SLUG` and `REVIEW_OVERDUE_TASK_SLUG`. With `schedules` Payload adds the table `payload_jobs_stats` and the column `payload_jobs.meta`, so it needs a migration too.

```ts
// before
payload.jobs.queue({ task: "payment-redispatch-events", input: {} }); // from a timer of your own
// after
paymentPlugin({ schedules: { redispatchEvents: [{ cron: "* * * * *", queue: "payments" }] } });
```
