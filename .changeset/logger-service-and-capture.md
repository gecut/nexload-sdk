---
"@nexload-sdk/logger": minor
---

Add `getLoggerService()` and `captureLogs()`.

`getLoggerService()` returns the `service` of the active configuration, or `SERVICE_NAME` or `"unknown"` before `configureLogger`. It replaces a read of `getPayloadLoggerConfig().options.base.service`, which copies the whole configuration.

`captureLogs()` from `@nexload-sdk/logger/testing` captures the lines of the shared `logger` and its children, and `restore()` puts back the configuration from before. It replaces a `configureLogger({ force: true, destination })` in tests, which stays active for the next test:

```ts
import { captureLogs, type LogCapture } from "@nexload-sdk/logger/testing";

let capture: LogCapture;

beforeEach(() => {
  capture = captureLogs({ service: "test", level: "info" });
});
afterEach(() => capture.restore());
```

Make the capture in `beforeEach`. After `restore()` it gets no more lines, so a capture made once for the file works only for the first test.

`createTestLogger()` stays the choice for code that takes a logger as an argument.
