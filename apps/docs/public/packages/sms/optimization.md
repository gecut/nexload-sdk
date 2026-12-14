# sms — Optimization

Production choices for @nexload-sdk/sms.

**Topic:** optimization
**Package:** `@nexload-sdk/sms` v0.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/sms/optimization/
## One worker per deployment

`sms.worker().start()` claims due messages every `intervalMs` (10 s) and sends them one at a time. Run one per deployment. A second worker is safe because claims are leased, but delivery is at-least-once: a lease that runs out can let two workers send the same message.

## Lease, timeout and batch size

The lease (`leaseMs`, 60 s) must exceed the adapter deadline (`adapterTimeoutMs`, 5 s). A pass claims `min(20, floor(leaseMs / (adapterTimeoutMs + 1 s)) - 1)` messages (9 by default; the extra second per message is the allowance for its report), so a batch ends inside one lease even if every send times out. `stop()` starts no new provider call: messages claimed but not started wait for their lease to run out.

## Retries

A thrown adapter error, a timeout, a missing adapter or mapping and credentials that do not open are retried with a backoff of `30 s x 2^(tries - 1)`, at most 3 tries (`retry.maxTries`, up to 20) and never more than `retry.maxDelayMs` (10 min) apart. Permanent rejections fail the message at once. A message whose reports never reach CMS fails with `CLAIM_LIMIT` after `maxTries + 5` claims instead of being re-sent forever.

## OTP latency

Send OTP with `sendNow`, not the queue: it reads the active provider (cached for `providerCacheMs`, 10 s), sends and records the result without waiting for a worker tick. Switching provider in the panel takes effect after the cache expires.

## Credentials cache

Opened credentials stay in API memory for `credentialsTtlMs` (60 s). A re-sealed value is a new token, so new credentials are never served from a stale entry.

## Postgres in production

Generate a migration on first install and after each upgrade. `template` is stored as text, so adding a template needs none. The `expiresAt` column of message expiry needs one on upgrade (a nullable indexed date).

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/sms/README.md) · [Integration guide](https://github.com/gecut/nexload-sdk/blob/main/docs/packages/sms.md) · [Matching skills](https://github.com/gecut/nexload-sdk/blob/main/skills/sms/cms/SKILL.md).
