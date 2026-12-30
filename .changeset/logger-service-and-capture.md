---
"@nexload-sdk/logger": minor
---

Add `getLoggerService()` and `captureLogs()`.

`getLoggerService()` returns the `service` of the active configuration, or `SERVICE_NAME` or `"unknown"` before `configureLogger`. It replaces a read of `getPayloadLoggerConfig().options.base.service`, which copies the whole configuration.

`captureLogs()` from `@nexload-sdk/logger/testing` captures the lines of the shared `logger` and its children, and `restore()` puts back the configuration from before. It replaces a `configureLogger({ force: true, destination })` in tests, which stays active for the next test:

```ts
const capture = captureLogs({ service: "test", level: "info" });

afterEach(() => capture.restore());
```

`createTestLogger()` stays the choice for code that takes a logger as an argument.
