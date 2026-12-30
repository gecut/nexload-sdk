---
"@nexload-sdk/payment": minor
---

End attempts that nobody paid, find payments that came back late, and let the customer go on while the provider is asked. This 0.x minor contains breaking changes.

| | Before | After |
| --- | --- | --- |
| An attempt that the customer left at the provider | asked about for ever | `expired` 5 minutes after the verify window, when `inquiry` says that nobody paid. No event comes with it |
| The same with an adapter without `inquiry` | `failed` with `VERIFY_WINDOW_MISSED` at the end of the window | the same, 5 minutes later |
| The verify window | counted from the creation of the attempt | counted from the last time that the customer got the redirect |
| An attempt that the worker asks about | became `verifying`, so the customer could not go on | stays `redirected` with an adapter that has `inquiry` |
| An attempt without a final answer after its window | asked with each pass | asked with a delay that doubles up to 6 h |
| An attempt that had ended, a callback came, and its payment could not be recorded | forgotten | asked about until the provider says whether it was paid; then it is recorded |
| A wrong amount for an attempt that had already ended | a log line, and a `cancel` for a type with `requiresItems` | also `onAttemptFailed` with `AMOUNT_MISMATCH`, once |
| A `redirected` attempt without an authority, which a failed write without adapter transactions could leave | took a place in each pass for ever | cannot happen any more; an old one is `expired` after `attemptTtlMs` |
| `payment.attempt.unresolved` | one line per attempt with `attemptId`, `provider`, `ageMs` | one line per pass with `count`, `attemptIds`, `providers`, `oldestAgeMs` |

A handler of `onAttemptFailed` must expect the event for an attempt that is `cancelled` or `expired`. Look for what an attempt became in its status, not in the events:

```ts
// before: an abandoned attempt stayed open
where: { status: { in: ["redirected", "verifying"] } }
// after: it is `expired`
where: { status: { equals: "expired" } }
```

An alert that reads `attemptId` of `payment.attempt.unresolved` must read `attemptIds`.

A success is still recorded once and always: also for an attempt that ended before, and also when a callback, the worker and a second worker report it at the same moment. A timeout or an error never ends an attempt.
