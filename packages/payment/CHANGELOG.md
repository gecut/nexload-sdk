# @nexload-sdk/payment

## 0.2.0

### Minor Changes

- 0c0011f: Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

  Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

  | Range                                | Before                                                                         | After                                             |
  | ------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------- |
  | `payload`, `@payloadcms/*`           | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0`                                 |
  | `react`, `react-dom`                 | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`                                            | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
  | `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17`                                                                 | `>=16.4.5 <17.0.0`                                |
  | `zod`                                | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0`                    | `>=4.6.0 <5.0.0`                                  |
  | Node.js                              | `>=20.9.0`, or not stated                                                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           |

  Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

  **`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

  **`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

  **`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

  **`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

  ```ts
  import { DayPicker } from "react-day-picker/persian"; // before
  import { DayPicker } from "@daypicker/persian"; // after
  ```

  **Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

  ```ts
  // before
  await payload.update({
    collection,
    id,
    data: { price: { fa: 7, en: 8 } },
    locale: "all",
  });
  // after
  await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
  await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
  ```

  **`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

  **`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

  The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 1206843: New columns for `@nexload-sdk/payment` on CMS, and no document locks on the collections that the engine writes. This 0.x minor contains breaking changes. Run a migration in two steps, and deploy CMS and API in any order.

  **New columns.** `payload migrate:create` writes them. No data migration is needed: old rows have a meaning.

  | Table              | Column                                                | Index                                           | In rows from before                                                                                                         |
  | ------------------ | ----------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
  | `payment_attempts` | `next_reconcile_at timestamp(3) with time zone`       | `payment_attempts_next_reconcile_at_idx`        | null: an open attempt is asked about once `updated_at` is older than `reconcileAfterMs` of its adapter; an ended one is not |
  | `payment_attempts` | `redirected_at timestamp(3) with time zone`           | –                                               | null: the time to pay counts from `expires_at`                                                                              |
  | `payment_attempts` | `reconcile_tries numeric DEFAULT 0`                   | –                                               | 0                                                                                                                           |
  | `payment_attempts` | `method_snapshot_mode varchar`                        | –                                               | null: the mode that the method has now                                                                                      |
  | `payment_events`   | `next_dispatch_at timestamp(3) with time zone`        | `payment_events_next_dispatch_at_idx`           | null: due once `updated_at` is older than 60 s                                                                              |
  | `payment_tasks`    | `claims numeric DEFAULT 0`, `polls numeric DEFAULT 0` | –                                               | 0                                                                                                                           |
  | `payment_refunds`  | `idempotency_scope varchar`                           | `payment_refunds_idempotency_scope_idx`, unique | null: no key                                                                                                                |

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

  |                                                                                                                         | Before                                                                       | After                                                                                                                                                                                                                                             |
  | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | A database adapter without transactions: SQLite without `transactionOptions`, Postgres with `transactionOptions: false` | ran, and a write that failed halfway could lose a payment or lock an invoice | Payload does not start: a `TypeError` at init names the setting to change                                                                                                                                                                         |
  | MongoDB, which was never supported                                                                                      | started, and failed at the first payment                                     | Payload does not start: a `TypeError` at init                                                                                                                                                                                                     |
  | An error that was caught inside a transaction of the engine                                                             | the operation could look like a success after a rollback                     | the operation rejects                                                                                                                                                                                                                             |
  | `cancelInvoice` and `markDelivered` in an after-commit callback, with the request of the commit                         | each write was stored on its own                                             | reject with a `TransactionEndedError`. Call them with a new request: `createLocalReq({}, payload)`                                                                                                                                                |
  | Collection hooks that you add to `payment-attempts`                                                                     | ran for every change                                                         | do not run when an attempt becomes `verifying`, `paid`, `failed`, `cancelled` or `expired`, or when its times or references change. For `redirected` they still run, and so do hooks on `payment-invoices`, `payment-refunds` and `payment-tasks` |
  | Field hooks and versions that you add to these collections                                                              | saw each change                                                              | do not see the moves                                                                                                                                                                                                                              |

  ```ts
  // before
  sqliteAdapter({ client: { url } });
  // after: turn transactions on; on Postgres leave out `transactionOptions: false`
  sqliteAdapter({ client: { url }, transactionOptions: {} });
  ```

  With transactions on, `:memory:` does not work on SQLite: use a file, or `file::memory:?cache=shared`. Writes in parallel can fail there with `SQLITE_BUSY`, so use Postgres in production.

  ```ts
  // before: a hook on payment-attempts
  hooks: {
    afterChange: [({ doc }) => doc.status === "failed" && notify(doc)];
  }
  // after: an event
  paymentPlugin({
    events: { onAttemptFailed: ({ payload }) => notify(payload) },
  });
  ```

  **Invoices and plugin options**

  |                                                                                | Before                                              | After                                                                                                                  |
  | ------------------------------------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
  | `createInvoice({ owner })`                                                     | a string, refused for a collection with numeric ids | a string or a number, stored as the collection needs it. `owner: order.customer` works without a conversion            |
  | `cancelInvoice`                                                                | left card-to-card attempts `created` for ever       | cancels those that were not submitted. A card-to-card start at the same moment gives no card and is `INVOICE_NOT_OPEN` |
  | `receiptUploadCollection` that is no collection                                | the submit of the customer failed                   | `TypeError` when the config is built. Add the collection before `paymentPlugin`                                        |
  | `roundingStep` below one unit of the invoice, such as 1 IRR for an IRT invoice | a `RangeError` for each method                      | counts as one unit                                                                                                     |

  **Payment methods in the admin panel**

  |                                                                               | Before                                                               | After                                                                                                                                                             |
  | ----------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Enabling a provider method without credentials, or duplicating an enabled one | allowed. The customer saw the method and each start failed           | refused with 422 and a Persian message. Pass `credentialsInput` in seeds and tests that create an enabled method. A method that is enabled already stays editable |
  | A refused credentials input                                                   | a `PaymentError`, which Payload shows as 500 "Something went wrong." | a Payload `APIError` (422) that names the wrong fields. The `PaymentError` is its `cause`                                                                         |
  | `instanceof` with an own subclass of `PaymentError`                           | true for each `PaymentError`                                         | true for its own errors only                                                                                                                                      |

  New options of `paymentPlugin`: `blockWhileVerifying`, `schedules`, `onSettled` and `logFailures`. New exports of `./payload`: `REDISPATCH_TASK_SLUG` and `REVIEW_OVERDUE_TASK_SLUG`. With `schedules` Payload adds the table `payload_jobs_stats` and the column `payload_jobs.meta`, so it needs a migration too.

  ```ts
  // before
  payload.jobs.queue({ task: "payment-redispatch-events", input: {} }); // from a timer of your own
  // after
  paymentPlugin({
    schedules: { redispatchEvents: [{ cron: "* * * * *", queue: "payments" }] },
  });
  ```

- 8f34c8c: Add a "Test connection" button for the credentials of a payment method. It works before the first save, for each type whose adapter can test: `zibal`, `snapppay`, and your own with `testConnection`. It is off until you turn it on.

  ```ts
  // CMS: the address of the route on your API.
  paymentPlugin({
    /* ... */ connectionTest: {
      url: "http://api:3000/payment/connection-test",
    },
  });

  // API: the token that CMS has.
  const payment = createPaymentServer({
    /* ... */ serviceToken: process.env.PAYMENT_SERVICE_TOKEN!,
  });

  // POST /payment/connection-test
  return payment.handleConnectionTest(request);
  ```

  Run `payload generate:importmap` after it. No database migration is needed.

  - The result is `ok`, `failed` (the credentials cannot work) or `unknown` (nobody can say, for example because the provider did not answer).
  - CMS still never talks to a provider. This is its only outbound request, it goes to your own API, and only with this option.
  - The test of `zibal` leaves one unpaid session of 10,000 IRR with the order id `connection-test` in the Zibal panel, because Zibal has no call that only checks a merchant.
  - An adapter gets it with `capabilities: { testConnection: true }` and a `testConnection(ctx)` method. `payment.testConnection(input)` runs it on API without the route.

- 1206843: Accept discounts, guard repeated starts, and answer a callback safely when the outcome is not known. This 0.x minor contains breaking changes.

  **Discounts.** A method with a negative `adjustmentPercent` broke the list of methods. Now it works from the list to the refund, and `adjustment.amount` is negative in the list. Deploy CMS and API before you save the first one.

  **New error codes.** `PaymentErrorCode` gets `CMS_TIMEOUT`, `VERIFICATION_IN_PROGRESS` and `REFUND_IN_PROGRESS`. An exhaustive `switch`, `match` or `Record` over it needs them:

  ```ts
  const titles: Record<PaymentErrorCode, string> = {
    // ...
    CMS_TIMEOUT: "Check the state of the payment",
    VERIFICATION_IN_PROGRESS: "Another payment is being verified",
    REFUND_IN_PROGRESS: "Another refund is in progress",
  };
  ```

  **Start**

  |                                                                                                      | Before                                                              | After                                                                                                                                               |
  | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Two starts at once with one key, and one of them fails at the provider                               | the attempt could fail while the other customer was paying it       | only an attempt without a redirect can fail; the losing start gets the redirect of the other one                                                    |
  | The same, when the customer of the other start is back already                                       | the error of the provider, or `INVALID_TRANSITION` without a status | `INVALID_TRANSITION` with `details.status` `verifying` or `paid`                                                                                    |
  | `failAttempt` for a `redirected` attempt                                                             | accepted                                                            | `INVALID_TRANSITION`                                                                                                                                |
  | A repeated start after the method or its card was disabled                                           | worked                                                              | `METHOD_UNAVAILABLE`, unless the customer has a redirect already                                                                                    |
  | A repeated start of an attempt that has a redirect, after the invoice was paid, cancelled or expired | gave the redirect again, and the customer could pay a second time   | `INVOICE_NOT_OPEN` or `INVOICE_EXPIRED`, as for a new start. With a card-to-card submission under review it is `REVIEW_PENDING`                     |
  | The mode of a method changes while a payment is open                                                 | the open payment used the new mode                                  | each payment keeps the mode that it started in. A sandbox attempt that has not reached the provider is `METHOD_UNAVAILABLE` once its method is live |
  | A method whose type has no adapter on API                                                            | `available: true`                                                   | `available: false` and one warning, `payment.method.adapter_missing`                                                                                |

  An attempt whose provider call failed has ended, and the next try needs a new key. Take one only when `details.status` says so. A network error, another error that is no `PaymentError`, and `CMS_TIMEOUT` keep the old one. Any other refusal without a status: send the same key once more, and that answer has it:

  ```ts
  // before
  await payment.start({ ...input, idempotencyKey: key }); // INVALID_TRANSITION for ever after a provider error
  // after
  if (!isPaymentError(error) || error.code === "CMS_TIMEOUT") return tryAgain(); // with the same key

  const status = error.details?.status;

  if (status === "verifying" || status === "paid") showPayment();
  else if (status || repeated)
    [key, repeated] = [crypto.randomUUID(), false]; // the attempt has ended
  else {
    repeated = true;
    tryAgain(); // once more with the same key
  }
  ```

  A new key while the first payment is `verifying` or `paid` would start a second payment. A refusal without a status does not rule that out, because CMS could not say where the attempt is. The same goes for `METHOD_UNAVAILABLE` when the customer had a redirect with the old key: read the state of the payment first.

  **Card-to-card.** A transfer that is reported after the invoice was paid another way or cancelled is still refused with `INVALID_TRANSITION`, and CMS now logs a `payment.card_to_card.submitted_late` warning with `attemptId`, `invoiceId` and `invoiceStatus`. Alert on it: the money must go back by hand.

  **Callback**

  |                                                                        | Before                                      | After                                                                                                                                  |
  | ---------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
  | A callback without an authority                                        | the attempt was verified                    | nothing changes and the browser gets `pending`. For a provider that never sends one, set `callbackAuthority: "none"` on the descriptor |
  | A payment that the invoice could not take                              | `status=paid`                               | `status=paid&late=1`, so the page can announce a refund                                                                                |
  | CMS does not answer                                                    | the browser waited without a limit          | `pending` after `cmsTimeoutMs`, 10 s by default, and the worker finds the payment                                                      |
  | A callback body                                                        | read without a limit                        | at most 64 KiB, else `error`                                                                                                           |
  | References that the callback brings (`providerRef` of `parseCallback`) | dropped when the verify had no final answer | stored on the attempt                                                                                                                  |
  | `adapterTimeoutMs`, `eligibilityTimeoutMs` that a timer cannot hold    | fired at once                               | `RangeError` from `createPaymentServer`                                                                                                |

  `listMethods`, `start`, `submitCardToCard` and `withdrawCardToCard` can now throw `CMS_TIMEOUT`, and CMS may still have done the work. `handleCallback` answers `pending` instead. After one from `submitCardToCard` or `withdrawCardToCard`, read the attempt before you try again.

  The start and callback routes need an idle timeout above `2 × adapterTimeoutMs + 3 × cmsTimeoutMs`, 60 s by default. Bun closes a silent connection after 10 s:

  ```ts
  server.timeout(request, 65);
  ```

  **Adapters**

  |                                              | Before                                                                               | After                                                                                                                        |
  | -------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
  | `pending` from `inquiry`                     | asked again for ever                                                                 | means that nobody has paid, and ends an attempt that nobody returned from. Answer `retryable` while the provider holds money |
  | A field of the wrong type in an answer       | the whole answer was refused by CMS, and the payment stayed open                     | the field is left out, `payment.provider.result_invalid` names it, and the payment is recorded                               |
  | `Infinity` or `NaN` in `timing`              | `Infinity` was accepted                                                              | refused by `defineAdapterDescriptor`                                                                                         |
  | `runAdapterContract`: `verify` and `inquiry` | checked `verifiedAmount` only                                                        | checks each field: a reference number is text, and an absent field is left out, not `null`                                   |
  | `runAdapterContract`: `redact`               | missed a credential that JSON escapes: one with a line break, a quote or a backslash | finds it                                                                                                                     |
  | `runAdapterContract`: `expectError`          | matched a `PaymentError` only                                                        | matches the `code` of any `Error`                                                                                            |

  ```ts
  // before
  async inquiry() { return { status: "pending", refNumber: null }; } // the money is reserved, not settled
  // after
  async inquiry() { return { status: "retryable" }; }
  ```

  `ctx.invoice` gives `request` the id and the `ref` of the invoice, for the order id in the panel of the provider. `ctx.previous` gives a task the last `pending` answer.

- 1206843: End attempts that nobody paid, find payments that came back late, and let the customer go on while the provider is asked. This 0.x minor contains breaking changes.

  |                                                                                                            | Before                                                        | After                                                                                                     |
  | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
  | An attempt that the customer left at the provider                                                          | asked about for ever                                          | `expired` 5 minutes after the verify window, when `inquiry` says that nobody paid. No event comes with it |
  | The same with an adapter without `inquiry`                                                                 | `failed` with `VERIFY_WINDOW_MISSED` at the end of the window | the same, 5 minutes later                                                                                 |
  | The verify window                                                                                          | counted from the creation of the attempt                      | counted from the last time that the customer got the redirect                                             |
  | An attempt that the worker asks about                                                                      | became `verifying`, so the customer could not go on           | stays `redirected` with an adapter that has `inquiry`                                                     |
  | An attempt without a final answer after its window                                                         | asked with each pass                                          | asked with a delay that doubles up to 6 h                                                                 |
  | An attempt that had ended, a callback came, and its payment could not be recorded                          | forgotten                                                     | asked about until the provider says whether it was paid; then it is recorded                              |
  | A wrong amount for an attempt that had already ended                                                       | a log line, and a `cancel` for a type with `requiresItems`    | also `onAttemptFailed` with `AMOUNT_MISMATCH`, once                                                       |
  | A `redirected` attempt without an authority, which a failed write without adapter transactions could leave | took a place in each pass for ever                            | cannot happen any more; an old one is `expired` after `attemptTtlMs`                                      |
  | `payment.attempt.unresolved`                                                                               | one line per attempt with `attemptId`, `provider`, `ageMs`    | one line per pass with `count`, `attemptIds`, `providers`, `oldestAgeMs`                                  |

  A handler of `onAttemptFailed` must expect the event for an attempt that is `cancelled` or `expired`. Look for what an attempt became in its status, not in the events:

  ```ts
  // before: an abandoned attempt stayed open
  where: { status: { in: ["redirected", "verifying"] } }
  // after: it is `expired`
  where: { status: { equals: "expired" } }
  ```

  An alert that reads `attemptId` of `payment.attempt.unresolved` must read `attemptIds`.

  A success is still recorded once and always: also for an attempt that ended before, and also when a callback, the worker and a second worker report it at the same moment. A timeout or an error never ends an attempt.

- 1206843: One refund at a time, tasks that never end by a guess, and events that say who gives the money back. This 0.x minor contains breaking changes.

  **Refunds**

  |                                                                        | Before                                                 | After                                                                                                                                           |
  | ---------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
  | A second provider refund while the first one runs                      | queued; the older total could win at the provider      | `REFUND_IN_PROGRESS` (409), also for the retry of a failed one. A manual refund is still accepted                                               |
  | A provider refund, or the retry of a failed one, after a manual refund | sent with a total that could pay the manual part twice | `REFUND_NOT_SUPPORTED` (400) with `reason: "prior-manual-refund"`. Refund the rest manually. A manual refund after provider refunds still works |
  | The same refund request sent twice                                     | two refunds                                            | one, when the request has an `idempotencyKey`. The panel sends one                                                                              |
  | A partial provider refund of an invoice that repeats an item id        | could name the wrong line                              | `REFUND_NOT_SUPPORTED`. Give each line its own id; a full or a manual refund still works                                                        |
  | The answer to a refused refund                                         | `{ code }`                                             | `REFUND_NOT_SUPPORTED` also has the `reason` when there is one                                                                                  |

  ```ts
  // before
  await post(`/api/payment-invoices/${id}/refund`, {
    baseAmount,
    reason,
    mode,
  });
  // after
  await post(`/api/payment-invoices/${id}/refund`, {
    baseAmount,
    reason,
    mode,
    idempotencyKey,
  });
  ```

  The key has 1 to 200 characters, else 400 `INVALID_IDEMPOTENCY_KEY`. The same request answers the first refund as it stands now, also with `status: "failed"`. Another request with the key is `IDEMPOTENCY_CONFLICT`.

  **Provider tasks**

  |                                                                               | Before                                                | After                                                                                                                                              |
  | ----------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
  | A task that the provider accepted (`pending`)                                 | failed after 5 answers, and a refund freed its amount | asked about until the answer is final, at most 6 h apart, also through errors. `payment.task.pending_long` tells about it after 3 days             |
  | A task that no worker reports about                                           | given out for ever                                    | fails with `REPORT_MISSING` after 20 claims. One that the provider accepted waits 6 h, logs `payment.task.report_missing` and is asked about again |
  | A delivery that is queued when the provider cancels the purchase              | still sent                                            | ends with `PURCHASE_CANCELLED`, and `markDelivered` answers `DELIVERY_NOT_PENDING`                                                                 |
  | The cancel of a wrong amount, when the right amount pays the attempt after it | still sent, and could take the payment back           | ends with `PAYMENT_CONFIRMED`                                                                                                                      |

  The last two end without `onTaskFailed`, because there is nothing to settle. Alert on two error lines: `payment.task.paid_attempt_cancelled` and `payment.task.cancel_unconfirmed`. Both ask you to check at the provider whether a paid invoice still has its money.

  **Events**

  |                                                                   | Before                                                                     | After                                                                                                                      |
  | ----------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
  | `onInvoicePaidLate`                                               | `attemptId`, `methodType`, `amount`, `invoiceStatus`                       | also `cancelQueued`                                                                                                        |
  | `onAttemptFailed` with `AMOUNT_MISMATCH`                          | `attemptId`, `failureCode`                                                 | also `expectedAmount`, `verifiedAmount`, `cancelQueued`                                                                    |
  | A slow handler                                                    | the operation, and the browser of the customer, waited for it              | the operation waits 3 s for each event, the redispatch job 30 s. The handler goes on; in the job it counts as a failed try |
  | An event whose handler fails                                      | tried again each minute                                                    | after 1 minute, then twice as long each time, up to an hour. It is never given up                                          |
  | A handler that rejects without a value                            | the event counted as delivered                                             | the event is tried again                                                                                                   |
  | `payment.event.dispatch_failed`                                   | a warning each time                                                        | a warning, and an error at the 10th try                                                                                    |
  | `lastError` of an event whose handler had a failed database query | the message with the values of the query, such as a phone number or a code | the reason that the database gave, or its code when it gave no text, without the values                                    |

  ```ts
  // before: could give the money back twice
  onInvoicePaidLate: ({ payload }) => refundAtProvider(payload.attemptId);
  // after: with `cancelQueued` the engine asks the provider to cancel
  onInvoicePaidLate: ({ payload }) =>
    payload.cancelQueued ? undefined : refundAtProvider(payload.attemptId);
  ```

  An alert on error lines can now see `payment.event.dispatch_failed`. A text that the old version stored in `lastError` stays until the redispatch job tries the event again, and every payment admin can read it until then. To clear it at once:

  ```sql
  UPDATE payment_events SET last_error = NULL WHERE last_error LIKE '%Failed query:%';
  ```

  A query through the driver itself, such as `payload.db.pool.query`, left no such mark. If a handler makes one, run the statement without its `WHERE`.

  After `onTaskFailed`, always check at the provider before you refund by hand. With `REPORT_MISSING`, `GATEWAY_TIMEOUT`, `GATEWAY_ERROR` or `PENDING` the provider may have done the work, and `error` names only the last try. Then retry the task in the panel, which is a new request to the provider, or refund by hand, never both.

- 1206843: A worker that one slow provider cannot hold up, that drains a backlog, tells its state and stops in time. This 0.x minor contains breaking changes.

  |                                                                              | Before                                                                | After                                                                                                                                                               |
  | ---------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Shutdown                                                                     | `await a.stop(); await b.stop();`, which adds up the waits            | `Promise.all` with `stop({ timeoutMs })`. At the limit the worker logs `payment.worker.stop_timed_out`; claimed tasks come back after their lease, 120 s by default |
  | Backlog                                                                      | a full batch of 50 attempts waits for `intervalMs`                    | the next pass follows at once while passes store final results                                                                                                      |
  | Attempts and tasks of a pass                                                 | one after another                                                     | providers side by side, 5 attempts each at a time, with the tasks beside them. After 3 timeouts in a row the rest of that provider waits for a later pass           |
  | `tick()`                                                                     | each call during a pass runs one more pass                            | all calls during a pass share one following pass                                                                                                                    |
  | `intervalMs` that a timer cannot hold                                        | became 1 ms                                                           | `RangeError` from `worker()`. The default is capped, whatever `reconcileAfterMs` an adapter has                                                                     |
  | `leaseMs` not above `adapterTimeoutMs + cmsTimeoutMs`, or not a whole number | accepted; tasks could run twice                                       | `RangeError` from `worker()`                                                                                                                                        |
  | Default `leaseMs`                                                            | 120 s                                                                 | twice `adapterTimeoutMs + cmsTimeoutMs`, and at least 120 s                                                                                                         |
  | Tasks per claim with the defaults                                            | 7                                                                     | 3, so that each one is reported inside the lease. Raise `leaseMs` for more                                                                                          |
  | Claims                                                                       | one statement per task, and workers waited for each other on Postgres | one statement per batch, and a worker skips the rows that another one is claiming                                                                                   |
  | Trace id                                                                     | none, or that of the request that started the worker                  | each pass has its own; a `tick()` inside `withLogContext` keeps the one of the caller                                                                               |

  ```ts
  // before
  await smsWorker.stop();
  await paymentWorker.stop();
  // after: the container is killed 30 s after SIGTERM and 5 s go to the load balancer, so every worker gets the same 15 s, at the same time
  await Promise.all([
    server.stop(),
    smsWorker.stop({ timeoutMs: 15_000 }),
    paymentWorker.stop({ timeoutMs: 15_000 }),
  ]);
  ```

  `stop()` cuts off inquiries only when its time is over. A `verify` or a task can move money, so it is never cut off.

  New: `status()` returns `{ state, runningSince, lastPass }` for a health check. Report a failure as degraded, not as "not ready", because a restart of API does not bring CMS back. `runPass` wraps each pass in a request context of your own.

- 8f34c8c: Add adapters for Zibal and SnappPay.

  ```ts
  // CMS
  import { snapppayDescriptor, zibalDescriptor } from "@nexload-sdk/payment";

  paymentPlugin({
    /* ... */ methodTypes: [zibalDescriptor, snapppayDescriptor],
  });

  // API
  import {
    snapppayAdapter,
    zibalAdapter,
  } from "@nexload-sdk/payment/server/adapters";

  createPaymentServer({
    /* ... */ adapters: [zibalAdapter, snapppayAdapter()],
    adapterTimeoutMs: 30_000,
  });
  ```

  - **`zibal`** has request, verify and inquiry. It has no provider refund: record a manual one. The test merchant `zibal` works in `sandbox` mode only.
  - **`snapppay`** has eligibility, request, verify with settle, full and partial refund. It needs invoice `items` and `customer: { mobile }` in `listMethods` and `start`. A positive `adjustmentPercent` is refused, because SnappPay forbids a fee for its own method.
  - Both were tested against simulated providers, not against the live services. Make a test payment with your own account before you open the shop.

  For your own adapters and checkout:

  - `listMethods` gives `eligibility: { title?, description?, reason? }` for a method whose provider said something. Show the texts as text, not as HTML.
  - `eligibility` of an adapter can return `title` and `description`.
  - `forbidsSurcharge: true` on a descriptor makes CMS refuse a positive `adjustmentPercent` for that type.

  If you have an adapter of your own with the type `zibal` or `snapppay`, keep it out of the same list: one type twice throws.

### Patch Changes

- 0c0011f: End a provider call at its deadline in every case. Before, the timer of the deadline did not keep the process alive, so a script or test could end before a call that never answered was reported as a timeout.

  `adapterTimeoutMs`, and `eligibilityTimeoutMs` of `payment`, must be above 0 and at most 2147483647 ms, the longest time that a timer can hold. With another value the provider is not called, and the call fails.

  `runAdapterContract` and `runSmsAdapterContract` report an adapter call that does not settle within 5 seconds as a failed fixture.

- 8f34c8c: Store the references that a callback brings (`providerRef` of `parseCallback`) before the provider is asked. Before, they were stored with the result of the verify, so they were lost when API ended in between, and a provider that needs them could not be asked again. CMS and API can be updated in any order.
- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [0c0011f]
- Updated dependencies [0c0011f]
- Updated dependencies [7663633]
- Updated dependencies [7663633]
- Updated dependencies [7663633]
- Updated dependencies [7663633]
- Updated dependencies [19defa5]
- Updated dependencies [19defa5]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [a0cce26]
- Updated dependencies [8f34c8c]
  - @nexload-sdk/logger@6.0.0
  - @nexload-sdk/persian@2.0.0
  - @nexload-sdk/payload-hooks@4.0.0
  - @nexload-sdk/payload-operations@3.0.0
  - @nexload-sdk/seal@0.2.0

## 0.1.0

### Minor Changes

- f4199a5: Add `@nexload-sdk/payment`, the payment engine: core contracts and pricing, a Payload plugin (invoices, attempts, verifications, refunds, tasks, events, card-to-card review), an API server with a reconcile and task worker (`server.worker().start()`), sealed provider credentials, an adapter contract suite (`./testing`) and a deterministic `mock` adapter.

  Provider credentials are sealed with `@nexload-sdk/seal` as JWE under the purpose `nexload:payment` (`PAYMENT_SEAL_PURPOSE`): `paymentPlugin({ sealPublicKey })` takes an SPKI PEM string and `createPaymentServer({ sealPrivateKeys })` takes PKCS#8 PEM strings (or `{ pem, kid }`). The admin panel edits them with `SealedCredentialsField`. Generate keys with `openssl`, see `@nexload-sdk/seal`; the environment convention is `NEXLOAD_SEAL_PUBLIC_KEY` (CMS) and `NEXLOAD_SEAL_PRIVATE_KEY` (API).

  Requires SQL database adapters (MongoDB is not supported) and `zod >=4.2.0 <5.0.0` (the admin panel uses `z.fromJSONSchema`). Real gateway adapters are not included yet.

### Patch Changes

- Updated dependencies [59c22ef]
  - @nexload-sdk/seal@0.1.0
