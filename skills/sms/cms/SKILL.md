---
name: sms-cms
description: "Use when wiring the Payload CMS side of @nexload-sdk/sms: smsPlugin options, the shared templates module and SmsRegister, enqueueSms on req, providers and activation, sensitive OTP templates, admin retry. Not for the API service (sms-api) or provider adapters (sms-adapter)."
metadata:
  package: "@nexload-sdk/sms"
  audience: consumer
---

# SMS CMS

## Purpose

Make Payload the single owner of SMS state. CMS stores providers (`sms-providers`) and the queue and log (`sms-messages`), and never talks to a provider. Provider traffic belongs to the API service (`sms-api`).

## Decision flow

```
1. Keys        Same X25519 pair as payment (see the seal skill): NEXLOAD_SEAL_PUBLIC_KEY to CMS,
               NEXLOAD_SEAL_PRIVATE_KEY to API only. SMS_SERVICE_TOKEN (>= 32 chars) to both.
2. Database    SQL adapter (Postgres / SQLite). MongoDB -> stop and tell the user: unsupported.
3. Templates   One module, imported by CMS and API: defineSmsTemplates([descriptors], { name: { tokens, optional?,
               sensitive?, ttlMs?, providers: { <type>: mapping } } }). Descriptors only, never adapters.
4. Register    declare module "@nexload-sdk/sms" { interface SmsRegister { templates: typeof templates } }
5. Plugin      smsPlugin({ sealPublicKey, serviceToken, isAdmin, providerTypes, templates, retry?, retention? })
               from "@nexload-sdk/sms/payload".
6. Migration   Hosts with migrations -> generate one on install and after each upgrade; run payload generate:importmap.
               Upgrade from 0.1.0: stop the old CMS before it runs, or split it (README, Database migrations).
7. Queue       enqueueSms(req, { template, to, tokens }, { idempotencyKey? }) with the request that holds the transaction.
               A hook or job that can run twice gives a key, for example `order:1042:created`.
8. Provider    An admin creates a provider in sms-providers with its credentials and activates it.
9. Retention   Off by default. smsPlugin({ retention: { sentMs, failedMs } }) and a job of the host that calls
               purgeSmsMessages(req) again while it returns more: true.
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| Importing `@nexload-sdk/sms/server` or an adapter in CMS code | CMS imports `.`, `./payload` and `./payload/client` only. Provider network code stays in API. |
| `NEXLOAD_SEAL_PRIVATE_KEY` in the CMS env | CMS gets only `sealPublicKey`. |
| `enqueueSms` with a fresh request, or after the commit | Pass the same `req` as the surrounding write. A rolled-back write then leaves no message. |
| Ignoring `{ queued: false }` | `reason: "invalid-receptor"` means the number is not an Iranian mobile. Surface it to the caller. `reason: "duplicate"` means a message with that key exists (`id`); it is not an error. |
| Checking for an existing row before `enqueueSms` | Pass `idempotencyKey`. The unique index decides, also for two transactions at once. |
| Sending OTP through the queue | OTP goes through `sendNow` on the API, which does not wait for a worker tick. |
| Token names that a provider rejects | Kavenegar accepts `token`, `token2`, `token3`, `token10`, `token20`, with `token` required. `defineSmsTemplates` throws at startup otherwise. |
| A template with no mapping for the active provider type | Activation is refused with `PROVIDER_UNMAPPED`. Add the mapping, or keep that provider inactive. |
| Marking an OTP template without `sensitive: true` | Sensitive tokens are hidden from every Payload read, cleared after the send and stored redacted. Without it the code stays readable in the panel. |
| Retrying an OTP or an immediate send from the admin | Refused (`INVALID_TRANSITION`): OTP tokens are cleared and an immediate send has no caller waiting. Send a new OTP. |
| Activating a provider that has no credentials, or copying the active one | Refused with `INVALID_CREDENTIALS` (422); the working provider stays active. Give `credentialsInput` in the same write. |
| `payload.update` with a `where` that reaches several providers and `isActive: true` | Refused (`INVALID_TRANSITION`, 409). Activate one provider by id. |
| `catch (error) { if (isSmsError(error)) }` around a write of `sms-providers` | The write throws a Payload `APIError`; the `SmsError` is `error.cause`. |
| Reading `CLAIM_LIMIT` on an OTP as "not delivered" | Nobody knows: the report was lost. The package does not send it again. Let the user ask for a new code. |
| Expecting old messages to disappear | Nothing deletes them without `retention` and a job. Keep at least the window of any count over `sms-messages` and the time in which an idempotency key can come again. |
| `isAdmin: () => true` | A real role check. It gates providers, the log and retry. |

## Providers

- Exactly one provider is active. Activating one deactivates the others in the same transaction. It needs credentials of its own and a mapping for each template.
- Credentials are entered in the panel, sealed in the browser with purpose `nexload:sms`, and stored as a token CMS cannot open.
- `template` is stored as text, so a new template needs no migration.

## Reference routing

- [Plugin API](references/plugin-api.md): options, collections, operations, error codes.

## Verification

In a test, register the `mock` provider, call `enqueueSms` inside a transaction, kill the transaction and check no row exists. Commit another, run the API worker with `mockSmsAdapter({ outbox })` and check the message is `sent`. For an OTP template, check the `tokens` field is `undefined` in an access-checked read and `null` once sent.
