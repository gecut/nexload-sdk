# Timeout, retry, and errors

## Cancellation

Check `ctx.signal.aborted` before expensive work and pass the signal to fetch, database/cache clients, timers, and waits. The manager ends a check or collector at its limit whether it listens or not, but cannot stop the work behind it. A `pg` pool takes no signal: set `connectionTimeoutMillis` and `statement_timeout` on it.

While a call that ignored its limit has not settled, a retry or the next run waits for it and does not start a second one. A new call starts only when the old one is older than 30 seconds and older than 10 times its limit. Then two calls can overlap, so operations must be idempotent and side-effect free.

## Timeout resolution

For checks and collectors: definition timeout, run override, manager default, then 1000 ms. Each must be above 0 and at most 2147483647; there is no value for "no limit". `budgetMs` of the run limits all of them together.

Timed-out checks get `CHECK_TIMEOUT`. Timeout status is manager-wide: unhealthy by default, or degraded when `defaults.unhealthyOnTimeout` is false.

## Retry behavior

`retries.attempts` counts additional attempts. Returned results retry only when their status matches `retryOn`, default unhealthy. Current manager behavior can retry thrown and per-attempt timed-out work whenever attempts remain, regardless of `retryOn`. Do not generalize that rule to the signal of the caller: once it is aborted, the check is reported as `CHECK_ABORTED` and no later attempt begins. When the budget is shorter than the next delay, the last result is returned at once.

Use low attempt counts. Compute worst-case duration including every timeout and delay. Backoff is base delay, base times attempt for linear, or base times `2^(attempt-1)` for exponential.

## Stable errors

Return an error object for known failures:

```ts
return {
  status: "unhealthy",
  metrics: { latencyMs },
  error: { code: "DATABASE_UNAVAILABLE", message: "Database check failed." },
};
```

Keep `code` machine-stable and `message` generic. Do not attach raw SQL, connection strings, response bodies, or credentials. A thrown value is normalized to `CHECK_THROWN`; custom metrics and domain error context are lost.

Raw reports can still contain cause messages even when public serialization suppresses them. Do not create sensitive causes.
