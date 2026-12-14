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
| `logger` | no | root logger | Child `sms.payload`. |

## Collections and operations

- `sms-providers`: `type`, `title`, `sender`, `isActive`, sealed credentials.
- `sms-messages`: `template`, `receptor`, `tokens`, `sensitive`, `mode` (`queued` or `immediate`), `status` (`queued`, `claimed`, `sent`, `failed`), `tries`, `heldTries`, `claims`, `nextAttemptAt`, `claimedAt`, `expiresAt`, `provider`, `providerType`, `providerMessageId`, `sentAt`, `lastError`, `providerData`.
- Operations under `/api/operations`: `sms.claimMessages`, `sms.reportMessage`, `sms.getActiveProvider`, `sms.recordImmediate`. Admin retry: `POST /api/sms-messages/:id/retry`.

## `enqueueSms(req, input)`

Returns `{ queued: true, id }` or `{ queued: false, reason: "invalid-receptor" }`. Throws `SmsError` with `TEMPLATE_UNKNOWN` or `INVALID_TOKENS`.

## Error codes

`INVALID_CREDENTIALS`, `SEAL_INVALID`, `SEAL_KEY_UNKNOWN`, `NO_ACTIVE_PROVIDER`, `PROVIDER_UNMAPPED`, `PROVIDER_ERROR`, `PROVIDER_TIMEOUT`, `INVALID_RECEPTOR`, `INVALID_TOKENS`, `TEMPLATE_UNKNOWN`, `MESSAGE_NOT_FOUND`, `INVALID_TRANSITION`, `PROVIDER_ACCOUNT`, `CLAIM_LIMIT`, `TEMPLATE_NOT_DEPLOYED`, `EXPIRED` (stored as `lastError` only, never thrown).
