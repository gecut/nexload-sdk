# API Reference & Compatibility

Public logger signatures, examples, and runtime compatibility.

**Topic:** api
**Package:** `@nexload-sdk/logger` v5.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/logger/api/
The inventory below is generated from the source entry points. The reference that follows describes the current source contract.

## Functions

### `captureLogs`

```ts
captureLogs(options?: Partial<Omit<LoggerOptions, "destination" | "force" | "pretty">>) => LogCapture
```

**Exported from:** `@nexload-sdk/logger/testing`

Captures the lines of the shared `logger` and its children, in every copy of this package, until `restore`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/testing.ts#L44)

### `configureLogger`

```ts
configureLogger(options: LoggerOptions) => Logger
```

**Exported from:** `@nexload-sdk/logger`

Public function exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/config.ts#L222)

### `createTestLogger`

```ts
createTestLogger(options?: Partial<LoggerOptions>) => { logger: Logger; entries: LogEntry[]; clear(): void; }
```

**Exported from:** `@nexload-sdk/logger/testing`

Creates a logger of its own. It does not see the lines of the shared `logger`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/testing.ts#L33)

### `getLogContext`

```ts
getLogContext() => LogBindings
```

**Exported from:** `@nexload-sdk/logger`

Public function exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/context.node.ts#L26)

### `getLoggerService`

```ts
getLoggerService() => string
```

**Exported from:** `@nexload-sdk/logger`

The service of the active configuration. It copies nothing, so it is cheap enough for every line.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/config.ts#L256)

### `getPayloadLoggerConfig`

```ts
getPayloadLoggerConfig() => PayloadLoggerConfig
```

**Exported from:** `@nexload-sdk/logger`

Public function exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/config.ts#L260)

### `resolveTraceId`

```ts
resolveTraceId(headers: Headers | HeaderRecord) => string
```

**Exported from:** `@nexload-sdk/logger`

Public function exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/trace.ts#L13)

### `traceHeaders`

```ts
traceHeaders() => Record<string, string>
```

**Exported from:** `@nexload-sdk/logger`

Public function exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/trace.ts#L19)

### `withLogContext`

```ts
withLogContext<T>(bindings: LogBindings, fn: () => T) => T
```

**Exported from:** `@nexload-sdk/logger`

Public function exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/context.node.ts#L22)

## Constants

### `DEFAULT_REDACT_PATHS`

```ts
DEFAULT_REDACT_PATHS: readonly string[]
```

**Exported from:** `@nexload-sdk/logger`

Public constant exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/redact.ts#L21)

### `TRACE_HEADER`

```ts
TRACE_HEADER: "x-trace-id"
```

**Exported from:** `@nexload-sdk/logger`

Public constant exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/trace.ts#L4)

### `logger`

```ts
logger: Logger
```

**Exported from:** `@nexload-sdk/logger`

Public constant exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/index.ts#L18)

## Interfaces

### `Logger`

```ts
interface Logger {
  trace: LogMethod;
  debug: LogMethod;
  info: LogMethod;
  success: LogMethod;
  warn: LogMethod;
  error: LogMethod;
  fatal: LogMethod;
  child(bindings: LogBindings): Logger;
  isLevelEnabled(level: LogLevel): boolean;
}
```

**Exported from:** `@nexload-sdk/logger`

Public interface exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/types.ts#L22)

### `LoggerOptions`

```ts
interface LoggerOptions {
  service: string;
  level?: LogLevel;
  release?: string;
  instance?: string;
  environment?: string;
  redact?: { paths?: string[]; replaceDefaults?: boolean; censor?: string };
  pretty?: boolean;
  destination?: { write(line: string): void };
  base?: Record<string, string | number | boolean>;
  force?: boolean;
}
```

**Exported from:** `@nexload-sdk/logger`

Public interface exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/types.ts#L34)

## Types

### `LogBindings`

```ts
type LogBindings = Record<string, unknown>;
```

**Exported from:** `@nexload-sdk/logger`

Public type exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/types.ts#L10)

### `LogCapture`

```ts
type LogCapture = {
  /** The parsed lines, always the same array. */
  entries: LogEntry[];
  /** Empties `entries`. */
  clear(): void;
  /** Puts back the configuration from before the capture. A second call changes nothing. */
  restore(): void;
  /** The same as `restore`. */
  [Symbol.dispose](): void;
};
```

**Exported from:** `@nexload-sdk/logger/testing`

Public type exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/testing.ts#L5)

### `LogEntry`

```ts
type LogEntry = {
  level: LogLevel;
  time: string;
  service: string;
  msg?: string;
  [key: string]: unknown;
};
```

**Exported from:** `@nexload-sdk/logger`

Public type exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/types.ts#L12)

### `LogLevel`

```ts
type LogLevel =
  | "trace"
  | "debug"
  | "info"
  | "success"
  | "warn"
  | "error"
  | "fatal";
```

**Exported from:** `@nexload-sdk/logger`

Public type exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/types.ts#L1)

### `PayloadLoggerConfig`

```ts
type PayloadLoggerConfig = {
  options: ReturnType<typeof buildPinoOptions>;
  destination?: LoggerOptions["destination"];
};
```

**Exported from:** `@nexload-sdk/logger`

Public type exported by @nexload-sdk/logger.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/config.ts#L21)

***

## Exported API Summary

Import the following from `@nexload-sdk/logger`. The testing helper has its own subpath.

| Export | Signature | Example and behavior |
|---|---|---|
| `logger` | `const logger: Logger` | `import { logger } from "@nexload-sdk/logger"`. The lazy proxy resolves the current configuration on each call. |
| Default export | `export default logger` | `import logger from "@nexload-sdk/logger"`. The default and named exports share the same proxy. |
| `getLoggerService` | `getLoggerService(): string` | `getLoggerService()` returns the `service` of the active configuration. Before `configureLogger` it returns `SERVICE_NAME`, or `"unknown"`. |
| `getPayloadLoggerConfig` | `getPayloadLoggerConfig(): { options: pino.LoggerOptions; destination?: { write(line: string): void } }` | Node.js Payload configuration bridge. Pass the options on as a whole: `hooks`, `onChild` and `formatters` hold the default redaction, and `redact.paths` holds only your own paths. Call `configureLogger()` before `buildConfig()`; rebuild Payload configuration after forced reconfiguration. |
| `configureLogger` | `configureLogger(options: LoggerOptions): Logger` | `configureLogger({ service: "shop-api" })` configures the runtime. |
| `withLogContext` | `withLogContext<T>(bindings: LogBindings, fn: () => T): T` | `withLogContext({ requestId: "req-123" }, handleRequest)` runs the handler with request bindings where async context is supported. |
| `getLogContext` | `getLogContext(): LogBindings` | `const { requestId } = getLogContext()` reads the current bindings. |
| `TRACE_HEADER` | `const TRACE_HEADER: "x-trace-id"` | `response.headers.set(TRACE_HEADER, traceId)` sends the trace ID in the response. |
| `resolveTraceId` | `resolveTraceId(headers: Headers \| Record<string, string \| undefined>): string` | `resolveTraceId(request.headers)` reuses an incoming ID matching `/^[A-Za-z0-9-]{8,64}$/` or generates a UUID. |
| `traceHeaders` | `traceHeaders(): Record<string, string>` | `const outbound = new Headers(traceHeaders())` copies the active trace header. With no active trace ID it returns an empty record. |
| `DEFAULT_REDACT_PATHS` | `const DEFAULT_REDACT_PATHS: readonly string[]` | The default redaction as a list of paths, for reading. The package applies these paths itself, so do not pass them to `redact.paths`. |

### Public Types

| Type | Signature | Example |
|---|---|---|
| `LogLevel` | `"trace" \| "debug" \| "info" \| "success" \| "warn" \| "error" \| "fatal"` | `const level: LogLevel = "warn"` |
| `LogBindings` | `Record<string, unknown>` | `const bindings: LogBindings = { module: "orders" }` |
| `Logger` | See methods below. | `const log: Logger = logger.child({ module: "orders" })` |
| `LoggerOptions` | See configuration signature below. | `const options: LoggerOptions = { service: "shop-api", level: "info" }` |
| `LogEntry` | `{ level: LogLevel; time: string; service: string; msg?: string; [key: string]: unknown }` | `const first: LogEntry \| undefined = entries[0]` |

All level methods use the same signature. They never throw, and a call at a disabled level reads no field.

```ts
interface Logger {
  trace(objOrMsg?: object | Error | string, msg?: string): void;
  debug(objOrMsg?: object | Error | string, msg?: string): void;
  info(objOrMsg?: object | Error | string, msg?: string): void;
  success(objOrMsg?: object | Error | string, msg?: string): void;
  warn(objOrMsg?: object | Error | string, msg?: string): void;
  error(objOrMsg?: object | Error | string, msg?: string): void;
  fatal(objOrMsg?: object | Error | string, msg?: string): void;
  child(bindings: LogBindings): Logger;
  isLevelEnabled(level: LogLevel): boolean;
}
```

`log.isLevelEnabled("debug")` checks whether debug events will be emitted. Levels map to `trace: 10`, `debug: 20`, `info: 30`, `success: 35`, `warn: 40`, `error: 50`, and `fatal: 60`.

```ts
interface LoggerOptions {
  service: string;
  level?: LogLevel;
  release?: string;
  instance?: string;
  environment?: string;
  redact?: { paths?: string[]; replaceDefaults?: boolean; censor?: string };
  pretty?: boolean;
  destination?: { write(line: string): void };
  base?: Record<string, string | number | boolean>;
  force?: boolean;
}
```

On Node, pretty output defaults to enabled outside production; `destination` takes precedence. Browser and Edge use pino browser output and ignore these server stream options. Server log records include `service`, `pid`, and ISO `time`, plus configured `release`, `instance`, and `environment` fields.

### Testing Subpath

```ts
function createTestLogger(options?: Partial<LoggerOptions>): {
  logger: Logger;
  entries: LogEntry[];
  clear(): void;
};

function captureLogs(options?: Partial<Omit<LoggerOptions, "destination" | "force" | "pretty">>): LogCapture;

type LogCapture = {
  entries: LogEntry[];
  clear(): void;
  restore(): void;
  [Symbol.dispose](): void;
};
```

```ts
import { createTestLogger } from "@nexload-sdk/logger/testing";

const { logger, entries, clear } = createTestLogger({ service: "test", level: "info" });
logger.success({ event: "order.lifecycle.placed", orderId: "123" }, "Order placed");

const event = entries[0]?.event;
clear();
```

The test logger captures parsed entries independently of global configuration. `clear()` empties the existing entries array.

`captureLogs` captures the shared `logger` and its children instead. `restore()` puts back the configuration from before the capture, and a second call changes nothing. Captures can be nested and can end in any order. A Payload logger that was built during a capture still writes to `entries` after `restore()`. TypeScript needs `@types/node`, the `ESNext.Disposable` lib, or `skipLibCheck` for `Symbol.dispose`. See [Testing](../guides/#testing) for an example.

***

Root export conditions `browser`, `edge-light`, and `worker` select the browser bundle; every other import gets the Node build. The `./testing` subpath is for Node.js only.

Default redaction covers the ten sensitive keys listed in the [guide](../guides/) at the top level and one level below, plus the explicit header and body paths. It does not recursively redact deeper keys. The censor defaults to `[REDACTED]`. Error serialization includes the type, a message of at most 500 characters without query parameters, a `code` that matches `/^(?:[A-Z][A-Z0-9_]{1,99}|[0-9A-Z]{5})$/`, at most two nested causes, the first three errors of an `AggregateError`, and a stack outside production.

## Runtime Compatibility Matrix

The package is ESM only and needs Node.js `>=22.12.0`, where `require()` also loads it.

| Runtime | Logging | Request context |
|---|---|---|
| Node.js and Bun | Server output with configurable destination | Async request bindings |
| Edge and browser | Same root API | Explicit bindings and trace headers |
