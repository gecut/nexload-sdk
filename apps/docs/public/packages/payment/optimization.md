# payment — Optimization

Production choices for @nexload-sdk/payment.

**Topic:** optimization
**Package:** `@nexload-sdk/payment` v0.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payment/optimization/
## One worker per deployment

`payment.worker().start()` reconciles stuck attempts and runs provider tasks. Run exactly one per deployment; the worker does nothing until `start()`. Task reports are checked against the claim time, so an overlapping worker during a rollout cannot report twice, but two permanent workers only add provider load. The interval defaults to the smallest adapter `reconcileAfterMs`, floored at 30 s.

## Task retries and leases

A failed provider task retries up to 5 tries, then fires `onTaskFailed`. CMS sets the task's `runAfter` to `2^tries × 30 s` after each retry report, and `claimTasks` returns only due tasks, so a backed-off task never holds a claim slot. The worker claims at most `leaseMs / adapterTimeoutMs − 1` tasks per pass so a slow provider cannot outlive the lease.

## Credentials cache and timeouts

Opened credentials stay in API memory for `credentialsTtlMs` (60 s) to avoid opening the sealed box on every call. Provider `request` and `verify` have a 15 s deadline (`adapterTimeoutMs`) and eligibility checks 5 s (`eligibilityTimeoutMs`); an adapter that ignores its `AbortSignal` still cannot hang a request. A timed-out verify leaves the attempt `verifying` for the worker instead of failing it.

## Event redispatch cadence

Schedule `payment-redispatch-events` every minute or two. It picks events undispatched for more than 60 s, 50 per run, fewest tries first, and a failing event waits 60 s before its next try, so a broken handler cannot starve healthy events. Keep handlers fast and idempotent; delivery is at-least-once.

## Postgres in production

Tests run on SQLite with transactions off; locking and the single-success guarantee rely on conditional updates and unique indexes, which Postgres enforces under real concurrency. Generate a migration on first install and after each upgrade.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/payment/README.md) · [Integration guide](https://github.com/gecut/nexload-sdk/blob/main/docs/packages/payment.md) · [Matching skills](https://github.com/gecut/nexload-sdk/blob/main/skills/payment/cms/SKILL.md).
