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

- CMS makes no outbound network calls. API reaches CMS only through `smsContract` operations (`sms.claimMessages`, `sms.reportMessage`, `sms.getActiveProvider`, `sms.recordImmediate`) mounted under `/api/operations`. A client uses `baseURL` with `/api` and `basePath: "/operations"`. CMS and API deploy separately, so a contract change is additive: an optional output field, or a new input that the API falls back from when CMS refuses it (`released`).
- CMS holds sealed tokens only. API holds the private keys and opens credentials in memory.
- Entry points: `.`, `./payload`, `./payload/client`, `./server`, `./server/adapters`, `./testing`. `.`, `./server`, `./server/adapters` and `./testing` never import `payload`; `./payload` never imports `./server` and never calls `fetch`; `./payload/client` imports only `@payloadcms/ui`, `react` and its own helpers.
- Lease primitives come from the private `@nexload-sdk/payload-db`, and the worker loop, deadline, credentials opening and admin-endpoint wrapper from the private `@nexload-sdk/plugin-kit`. Both are bundled into `dist`; no public `.d.ts` or built file names them.
- SQL database adapters only.

## Invariants

- Exactly one provider is active. `deactivateOthers` goes by the `data` of the write: the `doc` of an `afterChange` hook holds only the fields that the `select` of the request asks for. A write that activates a provider, or changes the type of the active one, is refused when a template has no mapping for the type (`PROVIDER_UNMAPPED`, 409) or when the provider would hold no credentials once the write is stored (`INVALID_CREDENTIALS`, 422; `willHoldCredentials` of `seal`). The guard runs in `beforeChange`, before the others are deactivated, so the working provider stays. It covers REST copies too, where Payload passes the source as `originalDoc`.
- One update call that reaches several providers and would activate one is refused whole (`INVALID_TRANSITION`, 409): Payload writes the documents in parallel, and each would switch the others off. Two separate requests may leave two active rows; the most recently updated wins. On SQLite without adapter transactions they can leave none.
- Collection hooks refuse with `refusal()` (`src/payload/collections/refusal.ts`): a public `APIError` with the code in `data` and the `SmsError` as `cause`. A plain `SmsError` from a hook becomes a 500 in the panel.
- Only the current lease holder's `reportMessage` counts (`endLease` on the `claimedAt` it holds). A stale report changes nothing.
- The provider stored on a message is the one the worker reports, so the log stays right after a switch. A deleted provider leaves `provider` empty and keeps `providerType`; the report does not fail on a foreign key.
- `enqueueSms` inserts on the caller's `req`: a rolled-back write leaves no message. With an `idempotencyKey` it inserts through the database handle of the request's transaction with "on conflict do nothing" (`insertOnce`), because a unique violation in Payload's create would end the transaction. No hooks run for such a row, and columns that it leaves out get the default of the table. So a new required field of `sms-messages` needs a default or a value in `enqueueSms`.
- Tokens of a sensitive template are never readable through Payload while queued. The access function of `tokens` says yes only for `sensitive === false`, because `select` can leave the flag out; `forceSelect` adds it, except to a `select` that excludes fields. A new field access function that reads another field needs the same two parts. The tokens are `null` after `sent` or `failed` (`endClaim` clears them in a conditional update of its own, before the status changes), and are stored as `"[redacted]"` for immediate sends. The `tokens` field refuses `where` queries. Sensitive messages and immediate sends cannot be retried from the admin.
- A template is mapped for every active provider type.
- Receptors are logged masked (`09*****4567`). Tokens, credentials, idempotency keys and provider payloads are never logged.
- `sent` and `failed` rows have `nextAttemptAt: null`. That keeps the claim query and the query for ended messages on the open rows.
- A sensitive message is sent at most once for each claim. A lease that runs out without a report ends it as `CLAIM_LIMIT`: nobody knows whether it was delivered.
- Every other queued message is delivered at least once. `claimLeases` does not re-check `nextAttemptAt`; the candidate query does. A row claimed, sent and re-queued by another worker between candidate read and claim can go out one backoff early. A timed-out send may still reach the provider, so it can arrive twice.

## Jobs and worker

- API runs one `sms.worker().start()` per deployment (or calls `tick()` of the same worker object from its scheduler). The results that CMS did not take live in that object, so a new worker for each call would lose them.
- `claimMessages`: `endMessages` first ends at most 100 rows as `EXPIRED` or `CLAIM_LIMIT`, also without an active provider. Then due `queued` rows and `claimed` rows with an expired lease are read in the order of `nextAttemptAt` and claimed with one `claimLeases`.
- Pass: report the kept results (`createPendingReports`), `claimMessages`, then for each message a check of stop, lease and expiry, `deliver` (template and tokens check, adapter and mapping lookup, credentials open, send with a deadline), `reportMessage`.
- Outcomes: invalid tokens (also an adapter that throws `SmsError("INVALID_TOKENS")` before any call, as Kavenegar does for a value over 100 characters) or a permanent provider rejection (including the provider's own `TEMPLATE_UNKNOWN`) fail the message; a thrown adapter error and a timeout are retried up to `maxTries`; a provider setup problem (`PROVIDER_ACCOUNT`, `INVALID_CREDENTIALS`, `SEAL_INVALID`, `SEAL_KEY_UNKNOWN`, `PROVIDER_UNMAPPED`, `TEMPLATE_NOT_DEPLOYED` for a template CMS queued but this API does not know) is held: it backs off up to `retry.maxHeldDelayMs` (10 min) without spending a try, counted in `heldTries`.
- Provider code tables (checked against the official docs 2026-12-14; source URL above each table in `src/server/adapters/`): Kavenegar account 401, 403, 407, 416, 418, 426, 429 (IP restricted), 501; permanent 400, 406, 411, 413, 420, 422, 424, 428, 431, 432, 607; transient 402, 409, 451 and the rest. Melipayamak account 0, 2, -1, -3, -7, -108, -109, -110, -111, 10, 12; permanent -10, -5, -4, -2, 7, 16, 17, 18, 35; transient -6, 6, 11, 19 and the rest.
- Expiry: `SmsTemplateDefinition.ttlMs` (positive integer, ms; effective TTL is `ttlMs`, else 600000 for `sensitive`, else none) is resolved by `defineSmsTemplates` and stored by `enqueueSms` as `expiresAt`. `claimMessages` ends a queued or lease-expired row with `expiresAt <= now` as `failed` / `EXPIRED` and never returns it, so expiry needs a worker that polls. A claimed message carries `expiresInMs`, a duration from the claim, which the worker checks before the send without comparing clocks. `reportMessage` fails a retry (held or not) with `EXPIRED` when the next attempt would land after `expiresAt`. `retryMessage` refuses an expired row with `INVALID_TRANSITION`. `EXPIRED` is stored and logged only; no operation throws it (contract status 409). `sendNow` rows have no expiry.
- Backoff `baseDelayMs x 2^(tries - 1)` (30 s, 60 s), capped at `retry.maxDelayMs` (10 min), at most 3 tries (`retry.maxTries` accepts 1 to 20), stored in `nextAttemptAt` so the claim filters on it.
- `claims` counts claims since the last report; a report or an admin retry resets it. A row claimed `maxTries + 5` times without a report is set `failed` (`CLAIM_LIMIT`) by `claimMessages` instead of being claimed, a sensitive one after its first claim. So a report that always fails never re-sends forever.
- The worker clips the provider failure code to 100 and the message id to 200 characters before reporting; a report whose data CMS refuses (validation, size, a value that JSON or the database cannot hold) is sent once more without `providerData`. A timeout, a lost connection or a refused token does not repeat it within the pass. A throwing adapter `redact` drops the provider answer and still reports `sent`.
- Kept results: a report that fails stays in the worker with its own `claimedAt` and is sent again before the next claim. While a result failed fewer than 5 times, nothing new is claimed. A message that is handed out again with a kept `sent` or `failed` result is reported under the new claim, not sent. So a `sent` or `failed` result also stays when CMS answers `claimed`: the report came under an old claim and was ignored. That answer counts as no failure. At most 100 are kept; `flush` ends after 3 failed calls.
- `stop({ timeoutMs, signal })` sets a flag the pass checks before each message: no new provider call starts after it. Unstarted messages are reported as `released` (due at once, no try spent), one after another: on SQLite with transactions, parallel writes fail as busy when a host hook is asynchronous. It ends after 3 failures or one lease. Then the kept results are reported once more. What is still open is logged once as `sms.worker.reports_lost`. The order with the other parts of the process is in [Shutdown order](../architecture/SHUTDOWN.md).
- The loop is `createWorkerLoop` of `plugin-kit`: `more` is true only for a full batch with at least one message stored as `sent` or `failed`, and only when every report succeeded.
- CMS calls run through `runtime.callCms`, which aborts them after `cmsTimeoutMs` (10 s).
- Lease 60 s, interval 10 s, adapter timeout 5 s, batch `min(20, floor(lease / (timeout + 1 s report allowance)) - 1)` = 9, sequential sends, so a batch normally finishes inside one lease. A send starts only while `adapterTimeoutMs` still fits into the lease; the rest of the batch is released.
- `sendNow` sends immediately (OTP) and records the result with `recordImmediate`. It waits at most `recordWaitMs` (1 s) for the record; at most 100 slower writes go on in the background, and `flush()` waits for them.
- `purgeSmsMessages` deletes finished rows past `retention`, oldest first, in bounded batches with `db.deleteMany`. Nothing calls it, and `retention` has no default.

## Change checklist

- New adapter: `defineSmsAdapterDescriptor` (root entry, no network) and `defineSmsAdapter` (`./server/adapters`), pass `runSmsAdapterContract` with recorded fixtures. Descriptor goes to CMS `providerTypes` and the templates module, implementation to API `adapters`. Verify the provider's endpoint and response shape against its current docs.
- New contract operation: add to `src/contract`, handler in `src/payload/operations`, call from `src/server`. Datetimes use `z.iso.datetime()` (UTC `Z`).
- New template: add it to the shared templates module with a mapping for every provider type that may be active; create the template in each provider panel first.
- Migrations on Postgres hosts: first install needs one for `sms-providers` and `sms-messages`, and each stored field added after a release needs another (after 0.1.0: `idempotencyKey`, a nullable text with a unique index). `sms-messages` has `lockDocuments: false`, so it has no column in `payload_locked_documents_rels`; 0.1.0 had one. `payload migrate:create` puts the new column and the drop of the lock column into one migration, and old CMS code cannot save a document without the lock column. The README says how to split it. Keep its table current, one row for each published version. `template` is a `text` field on purpose: a select would be an enum needing a migration per template.
- Never log tokens, credentials, provider payloads or a full receptor; load the `logger` skill before touching log calls.

## Verification

```bash
pnpm exec turbo run build lint test test:integration --filter=@nexload-sdk/sms
SMS_POSTGRES_URL=postgres://… pnpm exec turbo run test:postgres --filter=@nexload-sdk/sms
```

`test:postgres` runs the files of `test:integration` on Postgres and fails without the variable. Each boot uses a schema of its own.

## Migrating a project with its own SMS queue

- OTP sends move from the CMS `otps` collection hook to the API: call `sms.sendNow({ template: "otp", to, tokens: { token: code } })` where the OTP is created.
- Replace `lib/committed-sms.ts` calls with `enqueueSms(req, ...)` on the same `req`.
- Remove the `sms-queue` collection and `modules/sms/queue-worker.ts`; the `sms-messages` collection and `sms.worker().start()` replace them. Move Kavenegar pattern names into the templates module.
- Remove `DISABLE_SMS`; register `mockSmsAdapter()` and activate a `mock` provider in development.
- Re-enter the Kavenegar API key in the `sms-providers` admin (it is sealed with purpose `nexload:sms`).
