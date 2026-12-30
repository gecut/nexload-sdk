# sms — Optimization

Production choices for @nexload-sdk/sms.

**Topic:** optimization
**Package:** `@nexload-sdk/sms` v0.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/sms/optimization/
## One worker per deployment

`sms.worker().start()` claims due messages every `intervalMs` (10 s) and sends them one at a time. After a full batch that made progress the next pass follows at once, so a backlog does not need a shorter interval. Run one per deployment. A second worker is safe because claims are leased.

Keep one worker object for the whole process, also when a scheduler calls `tick()`: it holds the results that CMS did not take. `stop()` reports them once more.

## Lease, timeout and batch size

The lease (`leaseMs`, 60 s) must exceed the adapter deadline (`adapterTimeoutMs`, 5 s). A pass claims `min(20, floor(leaseMs / (adapterTimeoutMs + 1 s)) - 1)` messages (9 by default; the extra second per message is the allowance for its report), so a batch normally ends inside one lease. When reports are slow, the worker gives the rest of the batch back instead of sending with a lease that is about to end, and logs the pass as `warn`. Then raise `leaseMs`. `stop()` starts no new provider call and gives unsent messages back at once.

## Retries

A thrown adapter error and a timeout are retried with a backoff of `30 s x 2^(tries - 1)`, at most 3 tries (`retry.maxTries`, up to 20) and never more than `retry.maxDelayMs` (10 min) apart. Permanent rejections fail the message at once.

A problem of the provider setup spends no try: an account problem, a missing adapter or mapping, credentials that do not open, or a template that the API does not know yet. The message is held and tried again with the same backoff, at most `retry.maxHeldDelayMs` (10 min) apart, until an admin fixes the setup or the message expires. So watch for the log event `sms.message.held`: these messages do not end as `failed` after three tries.

A message whose reports never reach CMS fails with `CLAIM_LIMIT` after `maxTries + 5` claims instead of being re-sent forever; a sensitive one after its first claim.

## OTP latency

Send OTP with `sendNow`, not the queue: it reads the active provider (cached for `providerCacheMs`, 10 s), sends and records the result without waiting for a worker tick. Sends that start together share one read of the provider. Switching provider in the panel takes effect after the cache expires.

A slow CMS does not hold the answer: `sendNow` waits at most `recordWaitMs` (1 s) for its log row, and the write goes on in the background. Call `flush()` at shutdown.

## Credentials cache

Opened credentials stay in API memory for `credentialsTtlMs` (60 s). A re-sealed value is a new token, so new credentials are never served from a stale entry.

## Table size

Messages stay until the host deletes them. Set `retention` and call `purgeSmsMessages` from a nightly job ([Retention](../guides/#retention)). The claim query stays fast without it, because finished messages have no `nextAttemptAt`; rows that an older version finished need the update of the changelog once.

## Postgres in production

Generate a migration on first install and after each upgrade. The one for the upgrade from 0.1.0 holds two changes that belong to different moments of a rollout: see [Database migrations](../guides/#database-migrations). `template` is stored as text, so adding a template needs none.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/README.md) · [Integration guide](https://github.com/gecut/nexload-sdk/blob/main/docs/packages/sms.md) · [Matching skills](https://github.com/gecut/nexload-sdk/blob/main/skills/sms/cms/SKILL.md).
