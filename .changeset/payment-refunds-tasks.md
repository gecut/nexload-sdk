---
"@nexload-sdk/payment": minor
---

One refund at a time, tasks that never end by a guess, and events that say who gives the money back. This 0.x minor contains breaking changes.

**Refunds**

| | Before | After |
| --- | --- | --- |
| A second provider refund while the first one runs | queued; the older total could win at the provider | `REFUND_IN_PROGRESS` (409), also for the retry of a failed one. A manual refund is still accepted |
| A provider refund, or the retry of a failed one, after a manual refund | sent with a total that could pay the manual part twice | `REFUND_NOT_SUPPORTED` (400) with `reason: "prior-manual-refund"`. Refund the rest manually. A manual refund after provider refunds still works |
| The same refund request sent twice | two refunds | one, when the request has an `idempotencyKey`. The panel sends one |
| A partial provider refund of an invoice that repeats an item id | could name the wrong line | `REFUND_NOT_SUPPORTED`. Give each line its own id; a full or a manual refund still works |
| The answer to a refused refund | `{ code }` | `REFUND_NOT_SUPPORTED` also has the `reason` when there is one |

```ts
// before
await post(`/api/payment-invoices/${id}/refund`, { baseAmount, reason, mode });
// after
await post(`/api/payment-invoices/${id}/refund`, { baseAmount, reason, mode, idempotencyKey });
```

The key has 1 to 200 characters, else 400 `INVALID_IDEMPOTENCY_KEY`. The same request answers the first refund as it stands now, also with `status: "failed"`. Another request with the key is `IDEMPOTENCY_CONFLICT`.

**Provider tasks**

| | Before | After |
| --- | --- | --- |
| A task that the provider accepted (`pending`) | failed after 5 answers, and a refund freed its amount | asked about until the answer is final, at most 6 h apart, also through errors. `payment.task.pending_long` tells about it after 3 days |
| A task that no worker reports about | given out for ever | fails with `REPORT_MISSING` after 20 claims. One that the provider accepted waits 6 h, logs `payment.task.report_missing` and is asked about again |
| A delivery that is queued when the provider cancels the purchase | still sent | ends with `PURCHASE_CANCELLED`, and `markDelivered` answers `DELIVERY_NOT_PENDING` |
| The cancel of a wrong amount, when the right amount pays the attempt after it | still sent, and could take the payment back | ends with `PAYMENT_CONFIRMED` |

The last two end without `onTaskFailed`, because there is nothing to settle. Alert on two error lines: `payment.task.paid_attempt_cancelled` and `payment.task.cancel_unconfirmed`. Both ask you to check at the provider whether a paid invoice still has its money.

**Events**

| | Before | After |
| --- | --- | --- |
| `onInvoicePaidLate` | `attemptId`, `methodType`, `amount`, `invoiceStatus` | also `cancelQueued` |
| `onAttemptFailed` with `AMOUNT_MISMATCH` | `attemptId`, `failureCode` | also `expectedAmount`, `verifiedAmount`, `cancelQueued` |
| A slow handler | the operation, and the browser of the customer, waited for it | the operation waits 3 s for each event, the redispatch job 30 s. The handler goes on; in the job it counts as a failed try |
| An event whose handler fails | tried again each minute | after 1 minute, then twice as long each time, up to an hour. It is never given up |
| A handler that rejects without a value | the event counted as delivered | the event is tried again |
| `payment.event.dispatch_failed` | a warning each time | a warning, and an error at the 10th try |
| `lastError` of an event whose handler had a failed database query | the message with the values of the query, such as a phone number or a code | the reason that the database gave, or its code when it gave no text, without the values |

```ts
// before: could give the money back twice
onInvoicePaidLate: ({ payload }) => refundAtProvider(payload.attemptId)
// after: with `cancelQueued` the engine asks the provider to cancel
onInvoicePaidLate: ({ payload }) => (payload.cancelQueued ? undefined : refundAtProvider(payload.attemptId))
```

An alert on error lines can now see `payment.event.dispatch_failed`. A text that the old version stored in `lastError` stays until the redispatch job tries the event again, and every payment admin can read it until then. To clear it at once:

```sql
UPDATE payment_events SET last_error = NULL WHERE last_error LIKE '%Failed query:%';
```

A query through the driver itself, such as `payload.db.pool.query`, left no such mark. If a handler makes one, run the statement without its `WHERE`.

After `onTaskFailed`, always check at the provider before you refund by hand. With `REPORT_MISSING`, `GATEWAY_TIMEOUT`, `GATEWAY_ERROR` or `PENDING` the provider may have done the work, and `error` names only the last try. Then retry the task in the panel, which is a new request to the provider, or refund by hand, never both.
