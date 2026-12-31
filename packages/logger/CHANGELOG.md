# @nexload-sdk/logger

## 6.0.0

### Major Changes

- 4394120: A log line does not end a Next.js prerender, a production browser bundle logs like production, and the Edge build censors web objects.

  |                                                                                                        | Before                                        | After                                                                                      |
  | ------------------------------------------------------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------ |
  | A log call or `resolveTraceId` in a page with `cacheComponents`                                        | ends the prerender, and can fail `next build` | the page is prerendered                                                                    |
  | Production browser bundle without a `level`                                                            | `debug`, errors with a stack                  | `info`, errors without a stack                                                             |
  | Browser, frozen fields with an `err`                                                                   | throws                                        | writes the line, and does not change your object                                           |
  | Browser, `err: undefined`                                                                              | an error record of type `undefined`           | no `err`                                                                                   |
  | Browser or Edge, a `Headers`, `Request`, `Response`, `FormData`, `URLSearchParams` or `Map` as a field | throws, or an empty object                    | a plain object with the censored content, if it holds a default key or a path goes into it |
  | Browser or worker, `getPayloadLoggerConfig()`                                                          | lines that are not valid JSON                 | valid JSON lines                                                                           |

  What to do:

  - To keep `debug` in a production browser, call `configureLogger({ service, level: "debug" })` there. The bundler must replace `process.env.NODE_ENV`, as Next.js and Vite do. Without a bundler the browser build works as in development.
  - Look for a page that catches a failed read, logs it and shows a fallback. Before, the log line could stop its prerender. Now the page can be stored with the fallback until it is rendered again. If that must not happen, let the read throw, or render the section at request time.
  - In an Edge function or a worker, log chosen fields of a request. Such an object without a default key now reaches the console as it is, with all its content.
  - Delete `connection()`, a `"use cache"` or a client component that is there only for a log line.
  - Measure a duration in a Server Component with `performance.now()`. `Date.now()` in your own code still ends the prerender.
  - Next.js 16.5 does not run `instrumentation.ts` in `next build`. Set `SERVICE_NAME` in the build environment if the lines of the build need a service.
  - Call `configureLogger` at startup, not inside a render or a request. The logger reads the clock in the async context of that call.

- 4394120: A log call never throws, a line holds no query parameters, and the default redaction costs a fraction of the time.

  |                                                                                 | Before                                     | After                                                                        |
  | ------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------- |
  | A log call with a throwing getter or destination                                | throws into your code                      | writes the event `logger.write.failed`, or nothing if the destination throws |
  | `URL` or `Buffer` as a field                                                    | throws, or a placeholder                   | its JSON form                                                                |
  | `err` of a failed Drizzle query                                                 | message with `params:` and the values      | the text ends before `params:`, also in `stack` and `cause`                  |
  | `msg` that comes from the error                                                 | the raw `err.message`                      | at most 500 characters, without query parameters                             |
  | `err.code`                                                                      | a name that starts with a letter           | also five characters of `0-9A-Z`, such as `23505`                            |
  | `err` that is an object with a string `message`                                 | message `[object Object]`                  | `type`, `message`, `code`, `cause`                                           |
  | `err` that is an `AggregateError`                                               | `type`, `message`, `stack`, `cause`        | also `errors`, the first three                                               |
  | `{ error: new Error("m") }`                                                     | `{}`, or the own properties of the error   | the same record as under `err`                                               |
  | Own paths `customer.name` and `customer.*.zip` together                         | the censor can be written into your object | your object stays as it is                                                   |
  | Own path `users[*].phone`, and instances whose `toJSON` returns an inner object | the phone is written                       | `[REDACTED]`                                                                 |
  | `{ user: { phone: undefined } }`                                                | `"phone": "[REDACTED]"`                    | no `phone`                                                                   |
  | `getPayloadLoggerConfig().options.redact.paths`                                 | the default paths and yours                | only yours; `options` also has `hooks`, `onChild` and more `formatters`      |

  What to do:

  - Update alerts, dashboards and test snapshots that read `msg`, `err.message` or `error` of these lines. Add an alert on `event: "logger.write.failed"`: each such line is a log call to fix.
  - Pass the `options` of `getPayloadLoggerConfig()` on as a whole. If you build them again from single properties, keep `hooks`, `onChild` and `formatters`, because the default redaction is in them now.
  - Pass an error at the top level of the fields. An error deeper in them, such as `{ job: { error } }`, is still written with its own properties.
  - Delete a `try`/`catch` around a log call, and your own code that cuts query parameters from an error.

  The redaction covers what it covered before, and now also an error in the bindings of a child, on all loggers and on Payload's own logger. Your own paths reach into values with `toJSON` at each depth. The package censors the default keys itself, without a copy of each value. Pino gets only your own paths. A line with nine fields takes about a quarter of the time in Node.js, and a child that is made for a disabled level about a seventh. A path of your own that starts with a wildcard, such as `*.iban`, still makes pino copy every value, so prefer a path with a name.

  The development output prints `type [code]: message`, the stack, the errors of an `AggregateError`, and each cause after `Caused by:`.

- 0c0011f: Ship ES modules only. The CommonJS builds are gone.

  |                                      | Before                                                        | After                                                                                                                |
  | ------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | Files                                | `dist/index.mjs` and `dist/index.cjs`                         | `dist/index.js`                                                                                                      |
  | `require("@nexload-sdk/logger")`     | loads the CommonJS build                                      | loads the ES module, on Node.js 22.12 or later                                                                       |
  | Node.js                              | not stated; `persian` `>=20`, `payload-revalidate` `>=20.9.0` | `>=22.12.0`; `healthcheck-payload`, `payload-hooks` and `payload-revalidate` `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
  | `zod` for `@nexload-sdk/persian/zod` | `>=4.1.0 <5.0.0`                                              | `>=4.6.0 <5.0.0`                                                                                                     |

  What to do:

  - Update the Node.js image. An `import` needs no other change, and neither does a `require()` of an entry point.
  - A path into `dist`, for example in a bundler alias or a patch file, now ends in `.js`. Prefer the entry points of the package.
  - A tool that cannot load an ES module with `require()`, for example Jest without its ES module mode, needs a setting that transforms or imports these packages.
  - TypeScript reads the types under `moduleResolution` `Bundler`, `Node16` or `NodeNext`. The packages have no `main` and no top-level `types` any more, so the old `node` resolution does not find them.

  The declarations now resolve under NodeNext, for `import` and for `require()`. Entry points of one package share their code, so their module state exists once, and the packages are marked free of side effects, so a bundler drops an import that you do not use. The packages no longer ship declaration maps, which pointed to sources that are not in the package.

### Minor Changes

- 4394120: Add `getLoggerService()` and `captureLogs()`.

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

## 5.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.

## 5.0.1

### Patch Changes

- 9349709: Share logger configuration across every copy of the package in one process, so `configureLogger()` also applies to the CJS build and to separate server bundles.

## 5.0.0

### Major Changes

- 0bc8bcd: ### Migration
  - Log levels in output are now lowercase. `LOG_LEVEL` values are lowercase; uppercase values remain accepted.
  - `NexloadLogger`, renderers, and the `log-test` subpath have been removed.
  - Configure logging once with `configureLogger`.

### Minor Changes

- 47587b0: Add `getPayloadLoggerConfig()` to share SDK logging options and an explicit destination with Payload's own pino logger.

### Patch Changes

- 2ca2919: Export the `PayloadLoggerConfig` type returned by `getPayloadLoggerConfig()`.

## 4.1.0

### Minor Changes

- df4443b: republish

## 4.0.1

### Patch Changes

- 3dd0f8c: Rebuild HealthCheck Package

## 4.0.0

### Major Changes

- 8e2ccd3: rebuild all with ai

## 3.1.3

### Patch Changes

- d50bedc: .

## 3.1.2

### Patch Changes

- 375efd2: update deps and rebuild

## 3.1.1

### Patch Changes

- 45f667b: rebuild bundler

## 3.1.0

### Minor Changes

- 64ab8e1: update logger and env deps

### Patch Changes

- 0f4ac7d: remove extra tests

## 3.0.0

### Major Changes

- bb50397: remake without pino

## 2.5.0

### Minor Changes

- 04c5001: fix problems

### Patch Changes

- Updated dependencies [04c5001]
  - @nexload-sdk/env@2.1.1

## 2.4.0

### Minor Changes

- 47fe55a: init

## 2.3.0

### Minor Changes

- b48c35b: update deps

## 2.2.0

### Minor Changes

- a3a7a72: update

### Patch Changes

- Updated dependencies [a3a7a72]
  - @nexload-sdk/env@2.1.0

## 2.1.3

### Patch Changes

- acb2fb3: reinit
- Updated dependencies [acb2fb3]
  - @nexload-sdk/env@2.0.3

## 2.1.2

### Patch Changes

- 3998376: ci

  isfhguiudfgsdfs
  sdlofisldkjfn
  sdkjfnksdfjn

## 2.1.1

### Patch Changes

- 5950342: update
- Updated dependencies [5950342]
  - @nexload-sdk/env@2.0.2

## 2.1.0

### Minor Changes

- 4ad7e08: fix

## 2.0.1

### Patch Changes

- 43e467a: reinit
- Updated dependencies [43e467a]
  - @nexload-sdk/env@2.0.1

## 2.0.0

### Major Changes

- ca080ba: reinit

### Patch Changes

- Updated dependencies [ca080ba]
  - @nexload-sdk/env@2.0.0

## 1.0.5

### Patch Changes

- 8c0d1d9: reinit
- Updated dependencies [8c0d1d9]
  - @nexload-sdk/env@1.0.4

## 1.0.4

### Patch Changes

- 5ce3078: rever
- Updated dependencies [5ce3078]
  - @nexload-sdk/env@1.0.3

## 1.0.3

### Patch Changes

- 6e277a1: description
- Updated dependencies [6e277a1]
  - @nexload-sdk/env@1.0.2

## 1.0.2

### Patch Changes

- 38a5f46: files fixed
- Updated dependencies [38a5f46]
  - @nexload-sdk/env@1.0.1

## 1.0.1

### Patch Changes

- c96fe18: publish access

## 1.0.0

### Major Changes

- 8093666: initial first verison

### Patch Changes

- Updated dependencies [8093666]
  - @nexload-sdk/env@1.0.0
