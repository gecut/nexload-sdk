---
"@nexload-sdk/sms": minor
---

Add `@nexload-sdk/sms`: transactional SMS for Payload projects with a separate API service. Typed templates shared by CMS and API (`defineSmsTemplates`, per-provider mapping checked at startup), a Payload plugin with sealed provider credentials, one active provider, a queue and log (`sms-messages`) and `enqueueSms` on the request's transaction, and an API server (`createSmsServer`) with a leased worker, backoff retries and `sendNow` for OTP. Adapters: Kavenegar (`verify/lookup`), Melipayamak (shared-line `BaseServiceNumber`) and a mock. Entry points: `.`, `./payload`, `./payload/client`, `./server`, `./server/adapters`, `./testing`.

Requires Payload `>=3.85.0 <4.0.0` with a SQL adapter, and Node `>=20.9.0` for `./server`.
