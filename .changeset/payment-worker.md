---
"@nexload-sdk/payment": minor
---

A worker that one slow provider cannot hold up, that drains a backlog, tells its state and stops in time. This 0.x minor contains breaking changes.

| | Before | After |
| --- | --- | --- |
| Shutdown | `await a.stop(); await b.stop();`, which adds up the waits | `Promise.all` with `stop({ timeoutMs })`. At the limit the worker logs `payment.worker.stop_timed_out`; claimed tasks come back after their lease, 120 s by default |
| Backlog | a full batch of 50 attempts waits for `intervalMs` | the next pass follows at once while passes store final results |
| Attempts and tasks of a pass | one after another | providers side by side, 5 attempts each at a time, with the tasks beside them. After 3 timeouts in a row the rest of that provider waits for a later pass |
| `tick()` | each call during a pass runs one more pass | all calls during a pass share one following pass |
| `intervalMs` that a timer cannot hold | became 1 ms | `RangeError` from `worker()`. The default is capped, whatever `reconcileAfterMs` an adapter has |
| `leaseMs` not above `adapterTimeoutMs + cmsTimeoutMs`, or not a whole number | accepted; tasks could run twice | `RangeError` from `worker()` |
| Default `leaseMs` | 120 s | twice `adapterTimeoutMs + cmsTimeoutMs`, and at least 120 s |
| Tasks per claim with the defaults | 7 | 3, so that each one is reported inside the lease. Raise `leaseMs` for more |
| Claims | one statement per task, and workers waited for each other on Postgres | one statement per batch, and a worker skips the rows that another one is claiming |
| Trace id | none, or that of the request that started the worker | each pass has its own; a `tick()` inside `withLogContext` keeps the one of the caller |

```ts
// before
await smsWorker.stop();
await paymentWorker.stop();
// after: the container is killed 30 s after SIGTERM and 5 s go to the load balancer, so every worker gets the same 15 s, at the same time
await Promise.all([server.stop(), smsWorker.stop({ timeoutMs: 15_000 }), paymentWorker.stop({ timeoutMs: 15_000 })]);
```

`stop()` cuts off inquiries only when its time is over. A `verify` or a task can move money, so it is never cut off.

New: `status()` returns `{ state, runningSince, lastPass }` for a health check. Report a failure as degraded, not as "not ready", because a restart of API does not bring CMS back. `runPass` wraps each pass in a request context of your own.
