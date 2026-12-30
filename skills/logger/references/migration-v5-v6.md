# Migrate from v5 to v6

The API of v5 stays. What changes is the platform, the content of some lines, and the defaults in a browser.

## Order

1. Update Node.js to 22.12 or later. The package is ESM only. `require()` still loads it there, but a path into `dist` ends in `.js`.
2. Inside one service, update every copy of the package together: the one of the application and those of the SDK packages. All copies in one process share their configuration. You can deploy the services in any order.
3. Go through the tables below. Search for the code in the "Before" column.
4. Delete what v6 makes unnecessary.
5. Run one request, one failed request and one job, and read their lines.

## Lines and options

| | Before | After |
| --- | --- | --- |
| A log call with a throwing getter or destination | throws | writes `logger.write.failed`, or nothing if the destination throws |
| `URL` or `Buffer` as a field | throws, or a placeholder | its JSON form |
| `err` of a failed Drizzle query | message with `params:` | cut before `params:`, also in `stack` and `cause` |
| `msg` that comes from the error | the raw `err.message` | at most 500 characters, without query parameters |
| `err.code` | starts with a letter | also five characters of `0-9A-Z`, such as `23505` |
| `err` that is an object with a string `message` | `[object Object]` | `type`, `message`, `code`, `cause` |
| `err` that is an `AggregateError` | no `errors` | the first three `errors` |
| `{ error: new Error("m") }` | `{}` or its own properties | serialized like `err` |
| `{ user: { phone: undefined } }` | `"phone": "[REDACTED]"` | no `phone` |
| A path such as `users[*].phone` and instances with `toJSON` | the value is written, if `toJSON` takes it from an inner object | `[REDACTED]` |
| `getPayloadLoggerConfig().options.redact.paths` | defaults and custom paths | custom paths only; `options` also has `hooks`, `onChild` and more `formatters`: pass the object on as a whole |

Update alerts, dashboards and snapshots that read `msg`, `err.message` or `error`. Add an alert on `event: "logger.write.failed"`.

An error below the top level, such as `{ job: { error } }`, is still written with its own properties, which can hold query parameters. Move it to the top level.

## Next.js and browser

| | Before | After |
| --- | --- | --- |
| A log call or `resolveTraceId` in a page with `cacheComponents` | ends the prerender, can fail `next build` | the page is prerendered |
| Production browser bundle without a `level` | `debug`, with stacks | `info`, without stacks |
| Browser, frozen fields with an `err` | throws | writes the line, does not change the object |
| Browser, `err: undefined` | an error record of type `undefined` | no `err` |
| Browser or Edge, a web `Headers`, `Request`, `FormData` or `Map` as a field | throws, or an empty object | its content, with the sensitive values censored: log chosen fields |
| Browser or worker, `getPayloadLoggerConfig()` | invalid JSON lines | valid JSON lines |

- Check each page that catches a failed read, logs it and shows a fallback. It can now be stored with the fallback until it is rendered again. If that must not happen, let the read throw, or render the section at request time.
- Next.js 16.5 does not run `instrumentation.ts` in `next build`. Set `SERVICE_NAME` in the build environment if the lines of the build need a service.
- Call `configureLogger` at startup, not inside a render or a request.

## What to delete

| Old code | Replacement |
| --- | --- |
| `try`/`catch` around a log call | nothing |
| Own code that cuts `params:` from an error message | nothing, pass the error under `err` |
| `connection()`, `"use cache"` or a client component only for a log line | nothing |
| `getPayloadLoggerConfig().options.base.service` | `getLoggerService()` |
| `configureLogger({ force: true, destination })` in a test | `captureLogs()` in `beforeEach`, `restore()` in `afterEach` |
| `Date.now()` for a duration in a Server Component | `performance.now()` |

```ts
import { captureLogs, type LogCapture } from "@nexload-sdk/logger/testing";

let capture: LogCapture;

beforeEach(() => {
  capture = captureLogs({ service: "test", level: "info" });
});
afterEach(() => capture.restore());
```

Make the capture in `beforeEach`. After `restore()` it gets no more lines, so a capture made once for the file works only for the first test.

If you have a path that starts with a wildcard, such as `*.iban`, replace it with a path that has a name, such as `customer.iban`. The wildcard makes Pino copy every value of every line.
