# API contract

## Public signatures

```ts
type LogLevel = "trace" | "debug" | "info" | "success" | "warn" | "error" | "fatal";
type LogBindings = Record<string, unknown>;
type LogEntry = { level: LogLevel; time: string; service: string; msg?: string; [key: string]: unknown };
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
interface LoggerOptions {
  service: string; level?: LogLevel; release?: string; instance?: string; environment?: string;
  redact?: { paths?: string[]; replaceDefaults?: boolean; censor?: string };
  pretty?: boolean;                // default: NODE_ENV !== "production"
  destination?: { write(line: string): void };
  base?: Record<string, string | number | boolean>;
  force?: boolean;
}
export const logger: Logger;           // also default export
export function configureLogger(options: LoggerOptions): Logger;
export function getLoggerService(): string; // the active service, else SERVICE_NAME, else "unknown"
export function getPayloadLoggerConfig(): PayloadLoggerConfig; // for `logger` in Payload's buildConfig()
export function withLogContext<T>(bindings: LogBindings, fn: () => T): T;
export function getLogContext(): LogBindings;
export const TRACE_HEADER: "x-trace-id";
export function resolveTraceId(headers: Headers | Record<string, string | undefined>): string;
export function traceHeaders(): Record<string, string>;
export const DEFAULT_REDACT_PATHS: readonly string[];
// @nexload-sdk/logger/testing
export function createTestLogger(options?: Partial<LoggerOptions>): { logger: Logger; entries: LogEntry[]; clear(): void };
export type LogCapture = { entries: LogEntry[]; clear(): void; restore(): void; [Symbol.dispose](): void };
export function captureLogs(options?: Partial<Omit<LoggerOptions, "destination" | "force" | "pretty">>): LogCapture;
```

Import from `@nexload-sdk/logger` for the shared logger, configuration, and context helpers. Import the test helpers from `@nexload-sdk/logger/testing`, which is for Node only: `captureLogs` for code that uses the shared logger, `createTestLogger` for code that takes a logger.

## Behavior

- **Calls:** a level method never throws. A line that cannot be written becomes `event: "logger.write.failed"` with the reason under `err` and the original message. If the destination throws, the line is lost. A call at a disabled level reads no field.
- **Runtimes:** Node defaults to pretty output outside production; an explicit destination takes precedence. `browser`, `edge-light`, and `worker` select the browser bundle, where server pretty and destination settings do not apply and context is pass-through. A production browser bundle defaults to `info` without stacks, if the bundler replaces `process.env.NODE_ENV`.
- **Redaction:** the package censors the default keys at the top level and one level below, plus the explicit header and body paths, with `[REDACTED]`. It covers fields, child and context bindings, `base`, and what a `toJSON` reads and returns. Deeper keys need a path in `redact.paths`, which Pino applies, also inside a nested value with `toJSON`, such as an ORM document in `users[*].phone`. In the browser and Edge build, a `Headers`, `Request`, `Response`, `FormData`, `URLSearchParams` or `Map` that holds a default key, or into which a path goes, reaches the console as a plain object. Prefer a path with a name: one that starts with a wildcard, such as `*.iban`, costs time on every line.
- **Payload:** pass the options of `getPayloadLoggerConfig()` on as a whole. `hooks`, `onChild` and `formatters` hold the default redaction, and `redact.paths` holds only custom paths.
- **Captures:** `restore()` puts back the configuration from before. Captures can be nested. They replace the configuration of the process, so tests with a capture must not run at the same time in one process. `LogCapture` needs `@types/node`, the `ESNext.Disposable` lib, or `skipLibCheck`.
