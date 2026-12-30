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
| `cmsTimeoutMs` | 10 s | Deadline for one CMS call; past it a `TimeoutError`, not an `SmsError`. |
| `recordWaitMs` | 1 s | How long `sendNow` waits for its log row. `0`: not at all; `Infinity`: until the write ends. |

## `SmsServer`

| Member | Returns |
| --- | --- |
| `worker({ intervalMs?, leaseMs?, runPass? })` | `{ start(), tick(), stop({ timeoutMs?, signal? }), status() }`. Defaults 10 s and 60 s. A wrong time throws at creation. |
| `sendNow({ template, to, tokens })` | `{ messageId? }`; throws `SmsError` when not sent, or the error of the CMS call when the provider could not be read. |
| `flush()` | Resolves when the log rows that `sendNow` left behind are written or have failed. Never rejects. |

`status()` returns `{ state, runningSince, lastPass }` with `lastPass: { startedAt, durationMs, outcome, more } | null`.

## Log events

`sms.worker.started`, `sms.worker.stopped`, `sms.worker.pass_slow`, `sms.worker.pass_failed`, `sms.worker.stop_timed_out`, `sms.worker.reports_lost`, `sms.messages.completed`, `sms.messages.failed`, `sms.messages.release_failed`, `sms.message.report_failed`, `sms.message.report_retried`, `sms.message.report_gone`, `sms.report.repeat_failed`, `sms.report.dropped`, `sms.provider.redact_failed`, `sms.provider.sent`, `sms.provider.refused`, `sms.provider.send_failed`, `sms.delivery.crashed`, `sms.immediate.record_failed`. The README of the package has their levels and meaning.
