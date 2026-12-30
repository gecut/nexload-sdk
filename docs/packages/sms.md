# @nexload-sdk/sms

Transactional SMS for Payload CMS projects. Source of truth: `packages/sms/src/`. Usage and options: [`packages/sms/README.md`](../../packages/sms/README.md). Design: [`docs/superpowers/specs/2026-12-14-sms-design.md`](../superpowers/specs/2026-12-14-sms-design.md).

## Problem and ownership

| Owns | Does not own |
| --- | --- |
| Providers (`sms-providers`) and the queue and log (`sms-messages`) as Payload collections. | OTP generation, storage and checking. The project owns the code and hands it to `sendNow`. |
| Provider calls through adapters, on the API side only. | Free-text, bulk or marketing SMS, inbound SMS, delivery reports, automatic failover. |
| Sealed provider credentials, through `@nexload-sdk/seal` (purpose `nexload:sms`). | Key storage. The host keeps the private key in API env. |
| Typed templates shared by CMS and API, with a per-provider mapping checked at startup. | Admin-defined templates. The dev team creates templates in the provider panels. |

## Boundaries

```text
host code --enqueueSms(req)--> CMS (smsPlugin) --> SQL
API (createSmsServer) --smsContract + service token--> CMS
      |
      +--> provider (adapter, outbound only here)
```

- CMS makes no outbound network calls. API reaches CMS only through `smsContract` operations (`sms.claimMessages`, `sms.reportMessage`, `sms.getActiveProvider`, `sms.recordImmediate`) mounted under `/api/operations`.
- CMS holds sealed tokens only. API holds the private keys and opens credentials in memory.
- Entry points: `.`, `./payload`, `./payload/client`, `./server`, `./server/adapters`, `./testing`. `.`, `./server`, `./server/adapters` and `./testing` never import `payload`; `./payload` never imports `./server` and never calls `fetch`; `./payload/client` imports only `@payloadcms/ui`, `react` and its own helpers.
- Lease primitives come from the private `@nexload-sdk/payload-db`, and the worker loop, deadline, credentials opening and admin-endpoint wrapper from the private `@nexload-sdk/plugin-kit`. Both are bundled into `dist`; no public `.d.ts` or built file names them.
- SQL database adapters only.

## Invariants

- Exactly one provider is active. Activation is refused (`PROVIDER_UNMAPPED`) when a template has no mapping for the provider's type. Two concurrent activations may leave two active rows; the most recently updated wins.
- Only the current lease holder's `reportMessage` counts (`endLease` on the `claimedAt` it holds). A stale report changes nothing.
- The provider stored on a message is the one the worker reports, so the log stays right after a switch. A deleted provider leaves `provider` empty and keeps `providerType`; the report does not fail on a foreign key.
- `enqueueSms` inserts on the caller's `req`: a rolled-back write leaves no message.
- Tokens of a sensitive template are never readable through Payload while queued, are `null` after `sent` or `failed`, and are stored as `"[redacted]"` for immediate sends. The `tokens` field refuses `where` queries. Sensitive messages and immediate sends cannot be retried from the admin.
- A template is mapped for every active provider type.
- Receptors are logged masked (`09*****4567`). Tokens, credentials and provider payloads are never logged.
- Delivery is at-least-once. `claimLease` does not re-check `nextAttemptAt`; the candidate query does. A row claimed, sent and re-queued by another worker between candidate read and claim can go out one backoff early. A timed-out send may still reach the provider, so it can arrive twice.

## Jobs and worker

- API runs one `sms.worker().start()` per deployment (or calls `tick()` from its scheduler).
- Pass: `claimMessages` (due `queued` rows and `claimed` rows with an expired lease, oldest first, each claimed with `claimLease`), `deliver` (template and tokens check, adapter and mapping lookup, credentials open, send with a deadline), `reportMessage`.
- Outcomes: invalid tokens (also an adapter that throws `SmsError("INVALID_TOKENS")` before any call, as Kavenegar does for a value over 100 characters) or a permanent provider rejection (including the provider's own `TEMPLATE_UNKNOWN`) fail the message; a thrown adapter error and a timeout are retried up to `maxTries`; a provider setup problem (`PROVIDER_ACCOUNT`, `INVALID_CREDENTIALS`, `SEAL_INVALID`, `SEAL_KEY_UNKNOWN`, `PROVIDER_UNMAPPED`, `TEMPLATE_NOT_DEPLOYED` for a template CMS queued but this API does not know) is held: it backs off up to `retry.maxHeldDelayMs` (10 min) without spending a try, counted in `heldTries`.
- Provider code tables (checked against the official docs 2026-12-14; source URL above each table in `src/server/adapters/`): Kavenegar account 401, 403, 407, 416, 418, 426, 429 (IP restricted), 501; permanent 400, 406, 411, 413, 420, 422, 424, 428, 431, 432, 607; transient 402, 409, 451 and the rest. Melipayamak account 0, 2, -1, -3, -7, -108, -109, -110, -111, 10, 12; permanent -10, -5, -4, -2, 7, 16, 17, 18, 35; transient -6, 6, 11, 19 and the rest.
- Expiry: `SmsTemplateDefinition.ttlMs` (positive integer, ms; effective TTL is `ttlMs`, else 600000 for `sensitive`, else none) is resolved by `defineSmsTemplates` and stored by `enqueueSms` as `expiresAt`. `claimMessages` ends a due or lease-expired row with `expiresAt <= now` as `failed` / `EXPIRED` through the same `endLease` path as `CLAIM_LIMIT` (tokens cleared for sensitive rows) and never returns it. `reportMessage` fails a retry (held or not) with `EXPIRED` when the next attempt would land after `expiresAt`. `retryMessage` refuses an expired row with `INVALID_TRANSITION`. `EXPIRED` is stored and logged only; no operation throws it (contract status 409). `sendNow` rows have no expiry.
- Backoff `baseDelayMs x 2^(tries - 1)` (30 s, 60 s), capped at `retry.maxDelayMs` (10 min), at most 3 tries (`retry.maxTries` accepts 1 to 20), stored in `nextAttemptAt` so the claim filters on it.
- `claims` counts claims since the last report; a report or an admin retry resets it. A row claimed `maxTries + 5` times without a report is set `failed` (`CLAIM_LIMIT`) by `claimMessages` instead of being claimed, so a report that always fails never re-sends forever.
- The worker clips the provider failure code to 100 and the message id to 200 characters before reporting; a report whose data CMS refuses (validation, size, a value that JSON or the database cannot hold) is sent once more without `providerData`. A timeout, a lost connection or a refused token does not repeat it. A throwing adapter `redact` drops the provider answer and still reports `sent`.
- `stop()` sets a flag the pass checks before each message: no new provider call starts after it. Unstarted messages stay claimed until their lease runs out.
- Lease 60 s, interval 10 s, adapter timeout 5 s, batch `min(20, floor(lease / (timeout + 1 s report allowance)) - 1)` = 9, sequential sends, so a batch finishes inside one lease even if every send times out and every report takes a second.
- `sendNow` sends immediately (OTP) and records the result with `recordImmediate`.

## Change checklist

- New adapter: `defineSmsAdapterDescriptor` (root entry, no network) and `defineSmsAdapter` (`./server/adapters`), pass `runSmsAdapterContract` with recorded fixtures. Descriptor goes to CMS `providerTypes` and the templates module, implementation to API `adapters`. Verify the provider's endpoint and response shape against its current docs.
- New contract operation: add to `src/contract`, handler in `src/payload/operations`, call from `src/server`. Datetimes use `z.iso.datetime()` (UTC `Z`).
- New template: add it to the shared templates module with a mapping for every provider type that may be active; create the template in each provider panel first.
- Migrations on Postgres hosts: first install needs one for `sms-providers` and `sms-messages`, and each new stored field needs another (`expiresAt`, added with message expiry, is one: a nullable indexed date). `template` is a `text` field on purpose: a select would be an enum needing a migration per template.
- Never log tokens, credentials, provider payloads or a full receptor; load the `logger` skill before touching log calls.

## Verification

```bash
pnpm exec turbo run build lint test test:integration --filter=@nexload-sdk/sms
SMS_POSTGRES_URL=postgres://… pnpm exec turbo run test:postgres --filter=@nexload-sdk/sms
```

`test:postgres` runs the files of `test:integration` on Postgres and fails without the variable. Each boot uses a schema of its own.

## Migrating persianpartshop

- OTP sends move from the CMS `otps` collection hook to the API: call `sms.sendNow({ template: "otp", to, tokens: { token: code } })` where the OTP is created.
- Replace `lib/committed-sms.ts` calls with `enqueueSms(req, ...)` on the same `req`.
- Remove the `sms-queue` collection and `modules/sms/queue-worker.ts`; the `sms-messages` collection and `sms.worker().start()` replace them. Move Kavenegar pattern names into the templates module.
- Remove `DISABLE_SMS`; register `mockSmsAdapter()` and activate a `mock` provider in development.
- Re-enter the Kavenegar API key in the `sms-providers` admin (it is sealed with purpose `nexload:sms`).
