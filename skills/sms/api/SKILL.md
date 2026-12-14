---
name: sms-api
description: "Use when building the API service of @nexload-sdk/sms: createSmsServer, the operations client with the service token, worker start and stop, sendNow for OTP and its SmsError codes, seal key rotation, or messages stuck queued. Not for the Payload plugin (sms-cms) or adapters (sms-adapter)."
metadata:
  package: "@nexload-sdk/sms"
  audience: consumer
---

# SMS API

## Purpose

Run the only service that talks to SMS providers. It claims due messages from CMS, opens the sealed credentials in memory, sends through an adapter and reports the result. It reaches CMS only through `smsContract` operations.

## Decision flow

```
1. Client      createOperationsClient({ baseURL: CMS_URL, basePath: "/api/operations", operations: smsContract,
               baseInit: { headers: { Authorization: `Bearer ${token}` } } })
2. Server      createSmsServer({ cms, sealPrivateKeys, adapters, templates, logger })
3. Worker      const worker = sms.worker({ intervalMs }); worker.start();  // one per deployment
4. OTP         await sms.sendNow({ template: "otp", to, tokens: { token: code } })
5. Shutdown    await worker.stop()
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| Importing `@nexload-sdk/sms/payload` in API code | API imports `.`, `./server` and `./server/adapters`. |
| Giving the worker no active provider | Without an active provider nothing is claimed. An admin must activate one in CMS. |
| Waiting for the worker to send an OTP | `sendNow` sends immediately and records the result. |
| Swallowing a `sendNow` rejection | It throws `SmsError` when the SMS was not sent: `NO_ACTIVE_PROVIDER`, `TEMPLATE_UNKNOWN`, `INVALID_TOKENS`, `INVALID_RECEPTOR`, `PROVIDER_TIMEOUT`, `PROVIDER_ACCOUNT`, `PROVIDER_ERROR` or the provider's permanent code. Show the user a safe message and let them ask for a new code. |
| Retrying `sendNow` yourself in a loop | An immediate send is not retried by the package. Retry once at most, and only for `PROVIDER_TIMEOUT` or `PROVIDER_ERROR`. |
| Two workers, or none | One `worker().start()` per deployment. A second is wasteful but safe: claims are leased. |
| Dropping the old key on rotation | Keep old entries in `sealPrivateKeys` until admins re-enter credentials. |
| Logging the code, the full phone number or a provider response | Log the template, provider and masked receptor (`maskReceptor`). Never log tokens or credentials. |
| `adapterTimeoutMs` larger than the worker lease | `leaseMs` (default 60 s) must exceed `adapterTimeoutMs` (default 5 s); the batch is `floor(lease / (timeout + 1 s)) - 1`. |

## Delivery

- Pass: claim, send one at a time, report each. Permanent rejections fail the message; thrown errors, timeouts, a missing adapter or mapping and credentials that do not open are retried with backoff (30 s, 60 s), at most 3 tries.
- A message past its `expiresAt` (template `ttlMs`, default 10 minutes for `sensitive`) fails with `EXPIRED` at claim or when a retry would land after it; it is never sent and an admin cannot retry it.
- A message claimed `maxTries + 5` times without a report fails with `CLAIM_LIMIT`; `worker.stop()` starts no new provider call, so unstarted messages wait for their lease.
- Delivery is at-least-once: a provider can receive a duplicate when a lease expires or a send times out.
- A provider setup problem (`PROVIDER_ACCOUNT`, credentials, seal key, mapping) or a template CMS queued but this API does not know (`TEMPLATE_NOT_DEPLOYED`: deploy the API with the newer templates module) holds queued messages without spending tries, so they go out once an admin fixes it.

## Reference routing

- [Server API](references/server-api.md): options, defaults, worker behaviour.

## Verification

With `mockSmsAdapter({ outbox })`: queue a message from CMS, call `worker.tick()` and check the outbox and the `sent` status. Use a scenario `throw` for a receptor and check it goes back to `queued` with `lastError` `PROVIDER_ERROR`. Call `sendNow` with an OTP and check the log row stores `[redacted]`.
