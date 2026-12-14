# Server API

Source of truth: `packages/sms/README.md` and `packages/sms/src/server/`. In a consumer project the same files are under `node_modules/@nexload-sdk/sms/`.

## `createSmsServer(options)` from `@nexload-sdk/sms/server`

| Option | Default | Meaning |
| --- | --- | --- |
| `cms` | required | Operations client for `smsContract` with the service token. |
| `sealPrivateKeys` | required | PKCS#8 PEM strings, or `{ pem, kid }`. |
| `adapters` | required | `kavenegarAdapter`, `melipayamakAdapter`, `mockSmsAdapter()` or your own. |
| `templates` | required | The shared templates module. |
| `logger` | required | `@nexload-sdk/logger` logger. |
| `fetch` | global | Fetch handed to adapters. |
| `credentialsTtlMs` | 60 s | In-memory credentials cache. |
| `adapterTimeoutMs` | 5 s | Deadline for one provider send. |
| `providerCacheMs` | 10 s | How long `sendNow` reuses the active provider. |

## `SmsServer`

| Member | Returns |
| --- | --- |
| `worker({ intervalMs?, leaseMs? })` | `{ start(), tick(), stop() }`. Defaults 10 s and 60 s. |
| `sendNow({ template, to, tokens })` | `{ messageId? }`; throws `SmsError` when not sent. |

## Log events

`sms.worker.started`, `sms.worker.stopped`, `sms.messages.completed`, `sms.messages.failed`, `sms.message.report_failed`, `sms.message.report_retried`, `sms.provider.redact_failed`, `sms.provider.sent`, `sms.provider.refused`, `sms.provider.send_failed`, `sms.delivery.crashed`, `sms.immediate.record_failed`.
