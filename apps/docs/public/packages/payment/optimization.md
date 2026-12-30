# payment — Optimization

Production choices for @nexload-sdk/payment.

**Topic:** optimization
**Package:** `@nexload-sdk/payment` v0.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payment/optimization/
## One worker per deployment

`payment.worker().start()` asks about open attempts and runs provider tasks. Run exactly one per deployment. An overlapping worker during a rollout gets other tasks and cannot record a payment twice, but two permanent workers only add provider load.

The interval defaults to the smallest `reconcileAfterMs` of the adapters, at least 30 s. A pass that got a full batch and stored a final result is followed at once, so a backlog does not wait for the interval.

## One slow provider

Providers are asked side by side, up to 5 attempts each at a time. After 3 timeouts in a row the rest of that provider waits for a later pass. An attempt without a final answer past its window is asked with a delay that doubles up to 6 h, so old ones do not take the place of new ones.

## Task retries and leases

A provider task that fails is tried 5 times, `2^tries × 30 s` apart, then `onTaskFailed` comes. A task that the provider accepted is asked about for as long as it needs, at most 6 h apart. A task that waits is not claimed, so it never holds a slot.

A pass claims `leaseMs / (adapterTimeoutMs + cmsTimeoutMs) − 1` tasks, 3 with the defaults, so that each one can be reported inside the lease. For more tasks per pass raise `leaseMs`. The price: a task of a worker that died waits that long.

## Timeouts

Provider calls have a 15 s deadline (`adapterTimeoutMs`), eligibility checks 5 s (`eligibilityTimeoutMs`) and calls to CMS 10 s (`cmsTimeoutMs`). An adapter that ignores its `AbortSignal` still cannot hang a request. A verify that runs out of time leaves the payment open for the worker instead of failing it.

With lower values the customer waits less and the worker finds the result later. The idle timeout of the start and callback routes must stay above `2 × adapterTimeoutMs + 3 × cmsTimeoutMs`, see [Idle timeout of the host](../guides/#idle-timeout-of-the-host).

Opened credentials stay in API memory for `credentialsTtlMs` (60 s), so not each call opens the sealed value again.

## Event handlers

An operation waits 3 s for the handler of each event, and the browser of the customer waits with it. Write the slow part of the work into a queue and return.

Run `payment-redispatch-events` each minute. It picks 50 events that are due, fewest tries first. An event that fails again waits twice as long as before, up to an hour, so a broken handler cannot starve healthy events.

## Database

The engine writes the changed columns only and looks for no document locks on the six collections that it writes. The proof that a payment is recorded once rests on conditional updates and unique indexes; the races are tested on Postgres and on SQLite. Two refunds at the same moment wait for each other on Postgres. On SQLite one of them can be refused as busy; the same request with its `idempotencyKey` is safe to send again. Use Postgres in production.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/README.md) · [Integration guide](https://github.com/gecut/nexload-sdk/blob/main/docs/packages/payment.md) · [Matching skills](https://github.com/gecut/nexload-sdk/blob/main/skills/payment/cms/SKILL.md).
