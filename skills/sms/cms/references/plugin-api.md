# Plugin API

Source of truth: `packages/sms/README.md` and `packages/sms/src/payload/`. In a consumer project the same files are under `node_modules/@nexload-sdk/sms/`.

## `smsPlugin(options)` from `@nexload-sdk/sms/payload`

| Option | Required | Default | Meaning |
| --- | --- | --- | --- |
| `sealPublicKey` | yes | none | SPKI PEM public key. |
| `serviceToken` | yes | none | At least 32 characters; API sends it as a Bearer token. |
| `isAdmin` | yes | none | Who is an SMS admin. |
| `providerTypes` | yes | none | Descriptors offered in the panel. Duplicates throw. |
| `templates` | yes | none | The shared `defineSmsTemplates` module. |
| `retry.maxTries` | no | 3 | Tries before a message fails (1 to 20). |
| `retry.baseDelayMs` | no | 30000 | Delay before the second try; doubles per try. |
| `retry.maxDelayMs` | no | 600000 | Longest wait between normal retries. |
| `retry.maxHeldDelayMs` | no | 600000 | Longest wait between held retries (provider setup problems); held retries never spend a try. |
| `retention.sentMs`, `retention.failedMs` | no | off | How long finished messages stay after their last change, for `purgeSmsMessages`. |
| `onSettled` | no | none | Called once for each operation call, also for a refused one. |
| `logFailures` | no | `true` | `false` keeps unexpected failures out of Payload's log; needs `onSettled`. |
| `logger` | no | root logger | Child `sms.payload`. |

## Collections and operations

- `sms-providers`: `type`, `title`, `sender`, `isActive`, sealed credentials.
- `sms-messages`: `template`, `receptor`, `tokens`, `sensitive`, `mode` (`queued` or `immediate`), `status` (`queued`, `claimed`, `sent`, `failed`), `tries`, `heldTries`, `claims`, `nextAttemptAt`, `claimedAt`, `expiresAt`, `provider`, `providerType`, `providerMessageId`, `sentAt`, `lastError`, `providerData`, `idempotencyKey` (unique, `null` without a key). `nextAttemptAt` is `null` once a message is `sent` or `failed`. `tokens` is readable only for `sensitive: false`; an answer with `select` always holds `sensitive`, except with a `select` that excludes it, which hides `tokens`.
- A refused write of `sms-providers` throws a Payload `APIError` with `data.code` and the `SmsError` as `cause`: `INVALID_CREDENTIALS` 422, `PROVIDER_UNMAPPED` 409, `INVALID_TRANSITION` 409 (one update call for several providers).
- Operations under `/api/operations` (client: `baseURL` ends with `/api`, `basePath: "/operations"`): `sms.claimMessages`, `sms.reportMessage`, `sms.getActiveProvider`, `sms.recordImmediate`. Admin retry: `POST /api/sms-messages/:id/retry`.

## `enqueueSms(req, input, { idempotencyKey? })`

Returns `{ queued: true, id }`, `{ queued: false, reason: "invalid-receptor" }` or `{ queued: false, reason: "duplicate", id }`. Throws `SmsError` with `TEMPLATE_UNKNOWN` or `INVALID_TOKENS`, and a `TypeError` for a key that is not a string of 1 to 200 characters.

A key is taken as long as its message exists, also when it failed; the content is not compared; a rollback frees it. Administrators can read it. Hooks that a host added to `sms-messages` do not run for a message with a key.

## `purgeSmsMessages(req, { batchSize?, maxBatches? })`

Deletes `sent` and `failed` messages past `retention`, the oldest first, at most 500 x 20 rows for each call. Returns `{ deleted, more }`. Throws a `TypeError` without `retention`. Call it from a job, outside a transaction. Collection hooks do not run. A required relationship of the host to a message makes the call throw, and nothing newer is deleted until that host row is gone.

## Error codes

`INVALID_CREDENTIALS`, `SEAL_INVALID`, `SEAL_KEY_UNKNOWN`, `NO_ACTIVE_PROVIDER`, `PROVIDER_UNMAPPED`, `PROVIDER_ERROR`, `PROVIDER_TIMEOUT`, `INVALID_RECEPTOR`, `INVALID_TOKENS`, `TEMPLATE_UNKNOWN`, `MESSAGE_NOT_FOUND`, `INVALID_TRANSITION`, `PROVIDER_ACCOUNT`, `TEMPLATE_NOT_DEPLOYED`. `EXPIRED` and `CLAIM_LIMIT` are stored as `lastError` only, never thrown.
