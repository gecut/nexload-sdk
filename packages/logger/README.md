# @nexload-sdk/logger

**Configure-once structured logging for Node.js, Bun, Edge, and browsers, built on Pino.**

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/logger)](https://www.npmjs.com/package/@nexload-sdk/logger)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Bun | Edge | Browser](https://img.shields.io/badge/runtime-Node%20%7C%20Bun%20%7C%20Edge%20%7C%20Browser-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Caveats](#caveats)
- [Migration](#migration)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/logger` provides a single configure-once structured logger built on `pino` for server and client runtimes. It solves duplicated logger setup, inconsistent redaction, and unsafe `Error` serialization across Next.js, Node.js, Bun, and Payload CMS services. It is for application and package authors who want safe defaults, request-scoped context on Node/Bun, and isolated test capture.

What it is not:

- Not a log shipping agent or external transport collector (no Datadog, Loki, or OpenTelemetry transport built in).
- Not a distributed tracing SDK; it only propagates an `x-trace-id` header and AsyncLocalStorage bindings.
- Not an arbitrary-depth object scrubber; default redaction stops one level below the top-level log object.

## Philosophy

- **Configure once at startup:** A lazy proxy lets modules import `logger` at load time while binding to the runtime configuration set once by `configureLogger()`.
- **Safe defaults:** Sensitive keys (`password`, `token`, `secret`, `apiKey`, `authorization`, `cookie`, `otp`, `phone`, `mobile`, `merchant`), `Error` serialization, and ISO timestamps are enabled without boilerplate.
- **A log call is not a risk:** It never throws, it does not end a Next.js prerender, and it costs almost nothing at a disabled level.
- **Identifiers over payloads:** Context propagation and child bindings carry `requestId`, `traceId`, and entity IDs rather than full request bodies or credentials.
- **Explicit runtime boundaries:** Conditional exports route `browser`, `edge-light`, and `worker` to a browser-safe build while keeping Node `AsyncLocalStorage` isolated on the server.

## Install

```bash
pnpm add @nexload-sdk/logger
# or
npm install @nexload-sdk/logger
# or
yarn add @nexload-sdk/logger
# or
bun add @nexload-sdk/logger
```

This package has no required or optional peer dependencies (`pino` is a direct dependency).

| Package | Range | Required / Optional |
| --- | --- | --- |
| *(none)* | — | No peer dependencies |

## Quick start

Configure logging once at your service entry point, then import the `logger` proxy anywhere:

```ts
import { configureLogger, logger } from "@nexload-sdk/logger";

configureLogger({ service: "shop-api", release: process.env.RELEASE });

const log = logger.child({ module: "orders" });
log.info({ event: "order.lifecycle.created", orderId: "123" }, "Order created");
```

## Usage

Before configuration, the lazy logger uses environment defaults; children follow later configuration, including forced replacements. The `SERVICE_NAME` / `"unknown"` fallback applies to the unconfigured lazy logger and `createTestLogger`. Base output includes `service`, optional release, instance and environment, `pid`, and ISO `time`.

### Next.js instrumentation

Register the logger in `instrumentation.ts` before handling requests:

```ts
export async function register() {
  const { configureLogger } = await import("@nexload-sdk/logger");
  configureLogger({ service: "shop-web", release: process.env.RELEASE });
}
```

Configuration is stored process-wide, so one `configureLogger()` call in `instrumentation.ts` also applies to route handlers, Server Components and every other copy of the package in the same process.

#### Errors that reach the framework

Export `onRequestError` from the same file to log the errors that no code of yours handled:

```ts
import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const { logger } = await import("@nexload-sdk/logger");

  logger.error(
    { err, event: "web.request.failed", method: request.method, route: context.routePath },
    "Request failed",
  );
};
```

Log `context.routePath`, the pattern of the route. `request.path` holds the values from the URL. Next.js calls this function outside your `withLogContext`, so the line has no request bindings. A wrapper that logs an error and throws it again gives a second line, so let only one of the two log it.

Next.js also prints such an error itself, with its whole text, and this output does not go through the logger. Catch a failed query in your handler, log it there, and respond, so that its parameters do not reach that output.

#### `cacheComponents`

A log call or `resolveTraceId()` in a page does not end its prerender. The logger reads the clock and makes the trace id outside the render, in the async context of the `configureLogger()` call. So call `configureLogger()` at startup, not inside a render or a request.

- A line from a prerendered page appears when Next.js renders the page, for example in the output of `next build`. It does not appear for each request, and it can appear more than once in a build.
- A page that catches a failed read, logs it and shows a fallback can be stored with this fallback until it is rendered again. If that must not happen, let the read throw, or render the section at request time.
- Next.js 16.5 does not run `instrumentation.ts` in `next build`. There the logger uses its environment defaults. Set `SERVICE_NAME` in the build environment if these lines need a service.
- Your own clock reads still end the prerender. Measure `durationMs` in a Server Component with `performance.now()`, not with `Date.now()`.

### Payload CMS logger bridge

Call `configureLogger()` before `buildConfig()`, then pass `getPayloadLoggerConfig()` to `config.logger`:

```ts
import { configureLogger, getPayloadLoggerConfig } from "@nexload-sdk/logger";
import { buildConfig } from "payload";

configureLogger({ service: "cms" });

export default buildConfig({
  logger: getPayloadLoggerConfig(),
});
```

Payload creates its own Pino logger using the SDK's redaction, error serializer, request context mixin, base fields, ISO timestamps, level, and explicit `destination`.

Pass the options on as a whole. The default redaction is in `formatters`, `hooks` and `onChild`, and `redact.paths` holds only your own paths. You can add serializers, redaction paths, base fields, or a log formatter, but keep `hooks` and `onChild`.

> [!NOTE]
> The bindings of the very first child of Payload's logger are censored after they became text, if that logger has not written a line yet. The default keys are censored there too, but a value whose `toJSON` returns `phone` under another name stays readable, and an `Error` writes its own properties. Call `payload.logger.child({})` once before you bind such a value. A first line helps too, but only at an enabled level. A getter that throws in the bindings of that first child also throws out of `child()`. Loggers from this package do not have this limit.

### Log levels

| Level | Value | Use |
| --- | ---: | --- |
| `trace` | 10 | Very verbose diagnostics |
| `debug` | 20 | Diagnostics |
| `info` | 30 | Lifecycle and request summaries |
| `success` | 35 | Business milestones |
| `warn` | 40 | Handled degradation or retry |
| `error` | 50 | Unexpected failure needing attention |
| `fatal` | 60 | Process cannot continue |

Structured JSON uses lowercase level labels; the Node pretty stream displays them in uppercase. For an `err`, the pretty stream prints the type, the code, the message and the stack, then the errors of an `AggregateError`, then each cause after `Caused by:`.

Level methods accept an object, an `Error`, or a string message, followed by an optional message. Use `isLevelEnabled(level)` to guard expensive log construction.

### Redaction

By default the logger replaces the values of these keys with `[REDACTED]`:

- `password`, `token`, `secret`, `apiKey`, `authorization`, `cookie`, `otp`, `phone`, `mobile`, and `merchant`, at the top level of the fields and one level below it
- `body`, `req.body`, `headers.authorization`, `headers.cookie`, `req.headers.authorization`, and `req.headers.cookie`

This applies to the fields of a call, the bindings of `child()` and `withLogContext()`, the `base` fields, and, on Node.js and Bun, an object that `%j` writes into the message. A class instance is censored too: the logger censors what its `toJSON` reads and what it returns. The default redaction does not change your objects. A `URL`, a `Buffer`, or a `Date` is written in its JSON form.

The defaults stop one level below the top. `user.phone` is censored, but `user.profile.phone` and `users[0].phone` are not. Add a path for them:

```ts
import { configureLogger } from "@nexload-sdk/logger";

configureLogger({
  service: "shop-api",
  redact: { paths: ["customer.address.zip", "users[*].phone"] },
});
```

Set `replaceDefaults: true` to use only your own paths, or `censor` to change the replacement string.

The package censors the default keys itself, and Pino censors your own paths. A path that starts with a wildcard, such as `*.iban`, makes Pino copy every value of every line, so prefer a path with a name.

> [!WARNING]
> Log chosen fields of a request, not the request. A Node.js `IncomingMessage` under `req` is written with all its public properties, and its `rawHeaders` list holds the headers in clear text. In the browser and Edge build, a console prints more of an object than JSON does, for example a `Request` that is deeper in a field.

Your own paths apply to a value with `toJSON` twice: to what `toJSON` reads, and to what it returns. This holds at each depth, so `users[*].phone` also censors the documents of an ORM in a list. If one of these values cannot be converted, it becomes `"[unable to serialize]"`, and the rest of the field stays.

In the browser and Edge build, the console gets the objects of the call, and it prints the content of a `Headers`, `Request`, `Response`, `FormData`, `URLSearchParams` or `Map`. If such an object is a field and holds a default key, or if one of your paths goes into it, the console gets a plain object instead. This is also so if the path finds nothing there, because Pino clones each value into which a path goes, and a console cannot print the clone:

- The entries of a `Headers`, `FormData`, `URLSearchParams` or `Map` count as keys of the field, for the default keys and for your own paths.
- A `Request` becomes `{ method, url, headers }`, and a `Response` becomes `{ status, url, headers }`. The default redaction censors the `authorization`, `cookie` and `set-cookie` headers of these two and of a `Headers`, under each key of the fields.
- A `Set` becomes a list, if a path goes into it. Another object of the runtime, such as a `Blob`, a stream or an `AbortSignal`, becomes its own properties, as in JSON. This is mostly `{}`.
- An instance of a class with its own console output, `Symbol.for("nodejs.util.inspect.custom")` or `Symbol.for("edge-runtime.inspect.custom")`, can lose its line. If it holds a `Map` or a web object in a public property and a path goes into that property, the method of the class gets the plain content there. If it fails on this, the logger writes `logger.write.failed` instead of the line. The `ResponseCookies` of Next.js do this with `*.*.iban`. Log chosen cookies, not the whole object.
- A collection shows its first 1000 entries, and then `[Truncated]`.
- In all other cases the console gets the object itself, and the logger does not read its entries.

A path that starts with a wildcard, such as `*.iban`, goes into every object of every line. Prefer a path with a name there too.

> [!NOTE]
> Pino censors your own paths on a copy of the value, but it does not copy what a getter gives. If a path goes through a getter of an object that is deeper in the field, such as `order.customer.address.zip` with a getter `address` in the class of `customer`, Pino can write the censor into your object, or fail on a frozen one.

A getter of the field itself can give an object that the instance keeps in a private field or a closure, such as the headers of a request. The logger censors that object in its place while it writes the line, for the default paths and for your own, and then puts the values back. Your object is the same after the call. If such an object is frozen and only the instance can reach it, the line has `"[unable to serialize]"` for the field. In a browser, the console gets a copy of a field that was censored in this way. The copy shows `[Truncated]` after 1000 properties or 8 levels.

### Error serialization

Pass an `Error` under `err` or as the first argument:

```ts
import { logger } from "@nexload-sdk/logger";

try {
  await performOperation();
} catch (err) {
  logger.error({ err, event: "order.operation.failed" }, "Operation failed");
}

logger.error(new Error("Operation failed"));
```

The `err` serializer never throws, and it copies only these fields, because the other properties of an error can hold user data:

| Field | Content |
| --- | --- |
| `type` | The `name` of the error |
| `message` | At most 500 characters. For a failed query of Drizzle, the text ends before `params:`, so the values of the query are not in the line |
| `code` | A constant name such as `ECONNREFUSED`, or a five-character SQLSTATE such as `23505` |
| `stack` | Only outside production, also without query parameters |
| `cause` | At most two nested causes |
| `errors` | The first three errors of an `AggregateError` |

- Without a message of your own, `msg` is this same safe message. An `err` that has no `message` gives no `msg`.
- An object with a string `message`, such as an error from another realm, is written like an `Error`, without a stack. Any other value becomes `{ type, message }`.
- An `Error` under another top-level key, such as `{ error }`, is written in the same way, but `msg` is not derived from it.
- An `Error` deeper in the fields, such as `{ job: { error } }`, is not serialized. JSON then writes its own properties, which can include the parameters of a query. Pass errors at the top level.
- The logger does not change your message strings. Do not write an error into them.

### Lines that cannot be written

A log call never throws, so it needs no `try`/`catch`. If a line cannot be written, for example because a getter in its fields throws, the logger writes this line at the same level instead: `event: "logger.write.failed"`, the reason under `err`, and your message. The line keeps the bindings of the child and the request context.

If that line fails too, the logger tries once more without the part that can be the reason:

- On Node.js and Bun, it leaves out the request context, a mixin, your serializers and your log formatter. The `err` serializer of this package and your redaction paths still apply. If you have a serializer for the message, the line has the message `"Log record could not be written"`.
- In the browser, it leaves out the bindings of the child.

If the destination itself throws, the line is lost.

A binding of `child()` that cannot be read or written, for example because its serializer throws, becomes `"[unable to serialize]"`, and the other bindings stay. A serializer does not run on this placeholder. If your own redaction censor throws on the placeholder too, the binding is left out.

A call of `logger` or one of its children at a disabled level costs almost nothing: it reads no field and serializes no bindings.

### Request context and trace IDs

On Node.js and Bun, `withLogContext` preserves bindings across async calls; nested calls merge with inner bindings taking precedence:

```ts
import {
  logger,
  resolveTraceId,
  traceHeaders,
  withLogContext,
} from "@nexload-sdk/logger";

export async function GET(req: Request) {
  const traceId = resolveTraceId(req.headers);
  return withLogContext({ requestId: traceId, traceId }, async () => {
    logger.info({ event: "request.lifecycle.started" }, "Request started");
    return fetch("https://example.com/api", { headers: traceHeaders() });
  });
}
```

### Testing with `@nexload-sdk/logger/testing`

Use `captureLogs` for code that imports the shared `logger`. It captures the lines of `logger` and all its children until `restore()`, also of children that were made before:

```ts
import { captureLogs, type LogCapture } from "@nexload-sdk/logger/testing";
import { afterEach, beforeEach, expect, test } from "vitest";

let capture: LogCapture;

beforeEach(() => {
  capture = captureLogs({ service: "test", level: "info" });
});
afterEach(() => capture.restore());

test("logs the placed order", async () => {
  await placeOrder("123");
  expect(capture.entries[0]).toMatchObject({ event: "order.lifecycle.placed", orderId: "123" });
});
```

- `restore()` puts back the configuration from before the capture. Captures can be nested and can end in any order. A capture is also disposable: `using capture = captureLogs()`.
- The capture replaces the configuration of the whole process. Do not run tests that need separate captures at the same time in one process.
- A `configureLogger()` call during a capture is ignored, and its warning is in `entries`. With `force: true` it applies until the end of the capture.
- A Payload logger that was built during a capture still writes to `entries` after `restore()`.
- The type `LogCapture` names `Symbol.dispose`. TypeScript needs `@types/node`, the `ESNext.Disposable` lib, or `skipLibCheck` for it.

Use `createTestLogger` for code that takes a logger as an argument. It does not touch the shared logger, so such tests can run at the same time:

```ts
import { createTestLogger } from "@nexload-sdk/logger/testing";

const { logger, entries, clear } = createTestLogger({ service: "test" });
logger.info({ orderId: "123" }, "Created");
// entries[0] -> { level: "info", service: "test", orderId: "123", msg: "Created", ... }
clear();
```

## API

### Root entry (`@nexload-sdk/logger`)

| Export | Kind | Summary |
| --- | --- | --- |
| `logger` | `const` | Lazy `Logger` proxy (also exported as `default`) |
| `configureLogger` | `function` | Configures the global logger once and returns the proxy |
| `getLoggerService` | `function` | Returns the `service` of the active configuration, or the `SERVICE_NAME` / `"unknown"` fallback |
| `getPayloadLoggerConfig` | `function` | Returns `PayloadLoggerConfig` for Payload's `config.logger` |
| `withLogContext` | `function` | Runs a callback with `AsyncLocalStorage` bindings (pass-through on Edge/browser) |
| `getLogContext` | `function` | Returns current context bindings (`{}` on Edge/browser) |
| `DEFAULT_REDACT_PATHS` | `const` | The default redaction as a list of paths, for reading |
| `TRACE_HEADER` | `const` | Trace header name (`"x-trace-id"`) |
| `resolveTraceId` | `function` | Reuses a valid `x-trace-id` (8–64 characters of `[A-Za-z0-9-]`) from `Headers` or a string record; otherwise generates a UUID |
| `traceHeaders` | `function` | Returns `{ "x-trace-id": traceId }` when active, otherwise `{}` |
| `PayloadLoggerConfig` | `type` | Return shape of `getPayloadLoggerConfig()` |
| `Logger` | `type` | Logger interface (`trace`..`fatal`, `child`, `isLevelEnabled`) |
| `LoggerOptions` | `type` | Configuration options accepted by `configureLogger` |
| `LogLevel` | `type` | Union of supported level names |
| `LogBindings` | `type` | Record of structured context bindings |
| `LogEntry` | `type` | Parsed JSON log record shape |

### Testing subpath (`@nexload-sdk/logger/testing`)

| Export | Kind | Summary |
| --- | --- | --- |
| `createTestLogger` | `function` | Creates an isolated `{ logger, entries, clear }` test harness |
| `captureLogs` | `function` | Captures the shared `logger`: `{ entries, clear, restore }` |
| `LogCapture` | `type` | Return shape of `captureLogs()` |

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `service` | `string` | Required | Service name included in `base` fields |
| `level` | `LogLevel` | `LOG_LEVEL`, else `"info"` (prod) / `"debug"` | Minimum log threshold |
| `release` | `string` | `process.env.RELEASE` | Optional release identifier |
| `instance` | `string` | `undefined` | Optional instance identifier |
| `environment` | `string` | `undefined` | Optional environment label |
| `redact` | `{ paths?: string[]; replaceDefaults?: boolean; censor?: string }` | `DEFAULT_REDACT_PATHS`, `"[REDACTED]"` | Your own redaction paths, added to the defaults, and the replacement censor |
| `pretty` | `boolean` | `NODE_ENV !== "production"` | Enables pretty output on Node when no `destination` is set |
| `destination` | `{ write(line: string): void }` | `undefined` | Custom output stream; overrides `pretty` |
| `base` | `Record<string, string \| number \| boolean>` | `undefined` | Extra base fields merged into every record |
| `force` | `boolean` | `false` | Replaces an existing configuration when `true` |

## Runtime and compatibility

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `>=22.12.0`.
- **Node.js and Bun:** Full support, including `AsyncLocalStorage` request context, pretty stream, and `destination`.
- **Edge and Browser:** Selected automatically via `browser`, `edge-light`, and `worker` export conditions. Uses Pino browser object output; `pretty` and `destination` do not configure a server stream, `withLogContext` is pass-through, and `getLogContext()` returns `{}`. The bundler of your application replaces `process.env.NODE_ENV` in this build. If nothing replaces it and there is no `process` global, the logger works as in development: the default level is `debug`, and errors have a `stack`.
- **Testing subpath (`./testing`):** Node.js only.
- **Environment fallbacks:** Reads `SERVICE_NAME`, `LOG_LEVEL` (case-insensitive), `RELEASE`, and `NODE_ENV`.

## Caveats

> [!WARNING]
> Default redaction only matches keys at the top level and one level deep. A nested key two levels deep, such as `user.profile.phone`, is **not** redacted unless you add an explicit path.

> [!WARNING]
> Calling `configureLogger()` a second time without `force: true` logs a warning (`event: "logger.reconfigure.ignored"`) and returns the existing proxy. With `getPayloadLoggerConfig()`, you must rebuild Payload's config to pick up a forced reconfiguration.

> [!NOTE]
> `getPayloadLoggerConfig()` maps the SDK's `success` threshold (`35`) to `warn` (`40`)—the next standard Pino level—because Payload's logger uses standard Pino levels. Without an explicit `destination`, Payload writes JSON to its default stream.

## Migration

### From v5 to v6

A line now holds less: no query parameters, no own properties of an error under another key, and `info` without stacks from a production browser. Follow the [migration guide](https://github.com/gecut/nexload-sdk/blob/main/skills/logger/references/migration-v5-v6.md), which lists every change before and after, and what you can delete. It is also in the package, at `skills/logger/references/migration-v5-v6.md`.

### From v4 to v5

- Replace `NexloadLogger` and `createGlobalLogger` with `configureLogger` and the `logger` proxy; pass object bindings to `child()`.
- Replace the removed `@nexload-sdk/logger/log-test` subpath with `createTestLogger` from `@nexload-sdk/logger/testing`.
- Remove custom renderer APIs; use `pretty` or `destination` instead.
- Expect lowercase level labels in structured JSON output (`LOG_LEVEL` still accepts uppercase values).
- Pass errors under `err` or as the first argument to log methods.

## Related packages

- [payload-hooks](../payload-hooks/README.md) — Payload collection audit logging built on `@nexload-sdk/logger`
- [payload-preset](../payload-preset/README.md) — Composed Payload preset that bridges `@nexload-sdk/logger` into `config.logger`

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/logger/skills/`:

- `logger` — `skills/logger/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
