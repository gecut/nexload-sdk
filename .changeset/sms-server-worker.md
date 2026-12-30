---
"@nexload-sdk/sms": minor
---

Give every CMS call a limit, and keep the results that CMS did not take, so that an outage of CMS sends nothing twice. This 0.x minor contains breaking changes.

| Break | Before | After |
| --- | --- | --- |
| Report that CMS did not take | the message was sent again after its lease | the worker keeps the result and reports it first; it claims nothing new until CMS takes it, or until it failed 5 times. When CMS has claimed the message again, the result is reported under the new claim |
| CMS calls | no limit | `cmsTimeoutMs`, 10 s; then a `TimeoutError`, which is not an `SmsError` |
| `sendNow` with a slow CMS | waited for the write of its log row | waits at most `recordWaitMs`, 1 s; the write goes on in the background. `recordWaitMs: Infinity` for the old way |
| `adapterTimeoutMs` that a timer cannot hold | failed at each send | `TypeError` when the server is created |
| `intervalMs`, `leaseMs` above 2147483647 | accepted; such an interval became 1 ms | `RangeError` when the worker is created |
| Shutdown | `await a.stop(); await b.stop();`, which adds up the waits | one `Promise.all` with a `timeoutMs` for each. At the limit the worker logs `sms.worker.stop_timed_out` |
| Messages that `stop()` finds claimed but unsent | waited for their lease | go back to the queue at once, one after another, until three of these reports failed |
| Backlog | a full batch waited `intervalMs` | the next pass follows at once while passes make progress |
| `tick()` during a pass | each call ran one more pass | all calls share one following pass |
| Trace id of a pass | none, or that of the code that called `start()` | each scheduled pass has its own; a `tick()` inside `withLogContext` keeps the caller's |
| `sms.messages.completed` | always `outcome: "success"` | `outcome: "failure"` when CMS did not take a report, and level `warn` when the lease was too short for the batch |
| Types `SmsServer`, `SmsWorker` | `sendNow`, `worker`; `start`, `tick`, `stop` | also `flush`; also `status`. A test double of a host needs them |

```ts
// before
await worker.stop();

// after: the container is killed 30 s after SIGTERM and 5 s go to the load balancer, so every worker gets the same 15 s, at the same time
await Promise.all([server.stop(), worker.stop({ timeoutMs: 15_000 }), paymentWorker.stop({ timeoutMs: 15_000 })]);
await sms.flush(); // log rows that `sendNow` left behind
```

What to do:

- Keep one worker object for the whole process, also when a scheduler calls `tick()`, and call `stop()` before the process ends. The kept results live in that object.
- Code that reads the row of `sms-messages` right after `sendNow` calls `flush()` first.
- Alert on `sms.worker.reports_lost` and `sms.report.dropped`: the messages that they name may be sent again.

New: `worker.status()` for a health check, `runPass` for a host with a request context of its own, `stop({ timeoutMs, signal })`, `flush()`.

Fixed:

- A message is sent only while its lease lasts long enough for the whole send, and not after it expired between the claim and the send.
- `kavenegarAdapter` reads an answer whose `entries` is one object, so the message id is stored.
- Sends at the same moment read the active provider once.
- The provider data is left out of a repeated report only when CMS refused the data, not after a timeout.

Delivery stays at least once for a message that is not sensitive: a crash after the send, or a provider that accepts a message after `adapterTimeoutMs`, can still cause a second SMS.
