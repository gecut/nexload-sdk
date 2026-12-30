# Level and event rules

## Levels

| Level | Value | Use |
| --- | ---: | --- |
| `fatal` | 60 | The process cannot continue. |
| `error` | 50 | An unexpected failure needs attention. |
| `warn` | 40 | The application handles degradation, a retry, or a fallback. |
| `success` | 35 | A business milestone occurs. |
| `info` | 30 | A lifecycle event or one summary per request or job. |
| `debug` | 20 | Diagnostics such as rejected user input. |
| `trace` | 10 | Very verbose diagnostics. |

The outermost request/job wrapper logs a propagated failure once with `{ err, event, outcome: "failure", durationMs }`: use `error` for an unexpected failure and `warn` for a handled/expected failure. It emits one separate summary without `err`, then rethrows or responds. If a Next.js app exports `onRequestError`, that function logs the propagated failure in the place of the wrapper. Inner code that rethrows never logs; inner code that handles by fallback, retry, or swallowing logs once there. A provider adapter logs `warn` per retry attempt; whoever handles the final failure, usually the outermost wrapper, logs it once.

## Event names

Use a stable lowercase `domain.entity.action` name and a past-tense action, such as `payment.attempt.verified` or `sms.delivery.failed`. Keep IDs and other dynamic values in fields. Pass the short human message as the second argument to the level method.

## Field dictionary

| Field | Use |
| --- | --- |
| `event` | Stable event name used for filtering and grouping. |
| `msg` | Short human-readable description of what happened. |
| `durationMs` | Elapsed milliseconds for a timed operation, from `performance.now()`. |
| `outcome` | `success`, `failure`, or `retry` for a timed operation. |
| `attempt` | Attempt number on a retry event. |
| `provider` | Stable provider identifier, such as `zibal`. |
| `err` | The error, at the boundary that handles it and at the top level of the fields. |
| `requestId` | Identifier for the current request. |
| `traceId` | Identifier shared across correlated service calls. |

Use identifiers such as `orderId` or `userId` and allowlisted boundary metadata. Omit secrets, OTP codes, phone numbers, request bodies, provider payloads, and tokens. Default redaction covers common sensitive keys at the top level and one level deep; add a path for a deeper key. The serializer writes only the type, the message, a constant code, the causes and the errors of an `AggregateError`, and it cuts the parameters of a failed Drizzle query. Map an error whose message holds other sensitive values before you log it.

`logger.write.failed` is an event of the package: a line could not be written, and `err` holds the reason. Fix the log call that caused it, usually a getter in its fields that throws. A single value that cannot be written becomes a text that starts with `[unable to serialize`, and the rest of the line stays. `logger.reconfigure.ignored` reports a second `configureLogger` call without `force`.
