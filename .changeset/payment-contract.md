---
"@nexload-sdk/payment": minor
---

Accept discounts, guard repeated starts, and answer a callback safely when the outcome is not known. This 0.x minor contains breaking changes.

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

| | Before | After |
| --- | --- | --- |
| Two starts at once with one key, and one of them fails at the provider | the attempt could fail while the other customer was paying it | only an attempt without a redirect can fail; the losing start gets the redirect of the other one |
| The same, when the customer of the other start is back already | the error of the provider, or `INVALID_TRANSITION` without a status | `INVALID_TRANSITION` with `details.status` `verifying` or `paid` |
| `failAttempt` for a `redirected` attempt | accepted | `INVALID_TRANSITION` |
| A repeated start after the method or its card was disabled | worked | `METHOD_UNAVAILABLE`, unless the customer has a redirect already |
| A repeated start of an attempt that has a redirect, after the invoice was paid, cancelled or expired | gave the redirect again, and the customer could pay a second time | `INVOICE_NOT_OPEN` or `INVOICE_EXPIRED`, as for a new start. With a card-to-card submission under review it is `REVIEW_PENDING` |
| The mode of a method changes while a payment is open | the open payment used the new mode | each payment keeps the mode that it started in. A sandbox attempt that has not reached the provider is `METHOD_UNAVAILABLE` once its method is live |
| A method whose type has no adapter on API | `available: true` | `available: false` and one warning, `payment.method.adapter_missing` |

An attempt whose provider call failed has ended, and the next try needs a new key. Take one only when `details.status` says so. A network error, another error that is no `PaymentError`, and `CMS_TIMEOUT` keep the old one. Any other refusal without a status: send the same key once more, and that answer has it:

```ts
// before
await payment.start({ ...input, idempotencyKey: key }); // INVALID_TRANSITION for ever after a provider error
// after
if (!isPaymentError(error) || error.code === "CMS_TIMEOUT") return tryAgain(); // with the same key

const status = error.details?.status;

if (status === "verifying" || status === "paid") showPayment();
else if (status || repeated) [key, repeated] = [crypto.randomUUID(), false]; // the attempt has ended
else {
  repeated = true;
  tryAgain(); // once more with the same key
}
```

A new key while the first payment is `verifying` or `paid` would start a second payment. A refusal without a status does not rule that out, because CMS could not say where the attempt is. The same goes for `METHOD_UNAVAILABLE` when the customer had a redirect with the old key: read the state of the payment first.

**Card-to-card.** A transfer that is reported after the invoice was paid another way or cancelled is still refused with `INVALID_TRANSITION`, and CMS now logs a `payment.card_to_card.submitted_late` warning with `attemptId`, `invoiceId` and `invoiceStatus`. Alert on it: the money must go back by hand.

**Callback**

| | Before | After |
| --- | --- | --- |
| A callback without an authority | the attempt was verified | nothing changes and the browser gets `pending`. For a provider that never sends one, set `callbackAuthority: "none"` on the descriptor |
| A payment that the invoice could not take | `status=paid` | `status=paid&late=1`, so the page can announce a refund |
| CMS does not answer | the browser waited without a limit | `pending` after `cmsTimeoutMs`, 10 s by default, and the worker finds the payment |
| A callback body | read without a limit | at most 64 KiB, else `error` |
| References that the callback brings (`providerRef` of `parseCallback`) | dropped when the verify had no final answer | stored on the attempt |
| `adapterTimeoutMs`, `eligibilityTimeoutMs` that a timer cannot hold | fired at once | `RangeError` from `createPaymentServer` |

`listMethods`, `start`, `submitCardToCard` and `withdrawCardToCard` can now throw `CMS_TIMEOUT`, and CMS may still have done the work. `handleCallback` answers `pending` instead. After one from `submitCardToCard` or `withdrawCardToCard`, read the attempt before you try again.

The start and callback routes need an idle timeout above `2 × adapterTimeoutMs + 3 × cmsTimeoutMs`, 60 s by default. Bun closes a silent connection after 10 s:

```ts
server.timeout(request, 65);
```

**Adapters**

| | Before | After |
| --- | --- | --- |
| `pending` from `inquiry` | asked again for ever | means that nobody has paid, and ends an attempt that nobody returned from. Answer `retryable` while the provider holds money |
| A field of the wrong type in an answer | the whole answer was refused by CMS, and the payment stayed open | the field is left out, `payment.provider.result_invalid` names it, and the payment is recorded |
| `Infinity` or `NaN` in `timing` | `Infinity` was accepted | refused by `defineAdapterDescriptor` |
| `runAdapterContract`: `verify` and `inquiry` | checked `verifiedAmount` only | checks each field: a reference number is text, and an absent field is left out, not `null` |
| `runAdapterContract`: `redact` | missed a credential that JSON escapes: one with a line break, a quote or a backslash | finds it |
| `runAdapterContract`: `expectError` | matched a `PaymentError` only | matches the `code` of any `Error` |

```ts
// before
async inquiry() { return { status: "pending", refNumber: null }; } // the money is reserved, not settled
// after
async inquiry() { return { status: "retryable" }; }
```

`ctx.invoice` gives `request` the id and the `ref` of the invoice, for the order id in the panel of the provider. `ctx.previous` gives a task the last `pending` answer.
