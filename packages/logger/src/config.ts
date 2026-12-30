/* eslint-disable turbo/no-undeclared-env-vars -- These fallbacks are read at runtime, after the package build. */

import pino from "pino";

import type { Outside } from "./context.node.js";
import type { Stringify } from "./custom-paths.js";
import type { Logger, LoggerOptions, LogLevel } from "./types.js";

import { captureOutside, getLogContext, isBrowser } from "./context.node.js";
import { rememberPaths } from "./custom-paths.js";
import { isProduction } from "./environment.js";
import { LEVELS } from "./levels.js";
import { createLogMethod } from "./log-method.js";
import { createPrettyStream } from "./pretty.js";
import { createProxy } from "./proxy.js";
import { createRedactor, DEFAULT_REDACT_PATHS } from "./redact.js";
import { serializeError } from "./serialize-error.js";

type PinoLogger = pino.Logger<"success">;

export type PayloadLoggerConfig = {
  options: ReturnType<typeof buildPinoOptions>;
  destination?: LoggerOptions["destination"];
};

type Configuration = {
  logger: PinoLogger;
  config: PayloadLoggerConfig;
  // An installed older copy writes no `outside`.
  outside?: Outside;
  /** What `replaceConfiguration` puts back. */
  before?: LoggerState;
};

type LoggerState = {
  configured?: Configuration;
  fallbackLogger?: PinoLogger;
};

// Share state across every copy of this module in the process (two installed versions, separate bundles).
const stateKey = Symbol.for("@nexload-sdk/logger/state");
const runtime = globalThis as typeof globalThis & { [stateKey]?: LoggerState };

function getState(): LoggerState {
  return (runtime[stateKey] ??= {});
}

// Taken once when the module loads, never in a log call: that would keep the stores of each request alive.
// Next.js can load a copy inside a render. This keeps the stores of that one render, once per copy.
const moduleOutside = captureOutside();

/**
 * Reads the clock or a random value outside the render that called.
 * Next.js ends a prerender with `cacheComponents` when it reads one of them.
 * Wrap only the read. The rest of a log call needs the context of its caller.
 */
export function outside<T>(read: () => T): T {
  return (getState().configured?.outside ?? moduleOutside)(read);
}

let configuredProxy: Logger | undefined;

function isLogLevel(value: string): value is LogLevel {
  return Object.prototype.hasOwnProperty.call(LEVELS, value);
}

function resolveLevel(): LogLevel {
  const level = process.env.LOG_LEVEL?.trim().toLowerCase();

  if (level && isLogLevel(level)) {
    return level;
  }

  return isProduction() ? "info" : "debug";
}

function defaultService(): string {
  return process.env.SERVICE_NAME ?? "unknown";
}

/** The time as a part of the JSON line. The browser build of pino gives only the text, and Payload writes JSON. */
const jsonTime = isBrowser
  ? () => `,"time":"${pino.stdTimeFunctions.isoTime()}"`
  : pino.stdTimeFunctions.isoTime;

/** Runs only the redaction of pino on a record, for values that need it before pino gets the line. */
function createPathCensor(redact: { paths: string[]; censor: string }): Stringify {
  let censoring: pino.Logger | undefined;

  const censorPaths = (record: unknown) => {
    censoring ??= pino({
      redact,
      level: "info",
      // The clock would end a prerender in Next.js, see `outside`.
      timestamp: false,
      browser: { asObject: true, write: (censored) => { JSON.stringify(censored); } },
    }, { write() {} });
    censoring.info(record);
  };

  rememberPaths(censorPaths, redact.paths);

  return censorPaths;
}

function buildPinoOptions(options: Partial<LoggerOptions>) {
  const { paths = [], censor = "[REDACTED]", replaceDefaults = false } = options.redact ?? {};
  const customPaths = replaceDefaults ? [...paths] : paths.filter((path) => !DEFAULT_REDACT_PATHS.includes(path));
  const redact = { paths: customPaths, censor };
  const redactor = createRedactor({
    censor,
    defaults: !replaceDefaults,
    ...(customPaths.length > 0 ? { censorPaths: createPathCensor(redact) } : {}),
  });

  return {
    redact,
    serializers: { err: serializeError },
    hooks: { logMethod: createLogMethod(redactor) },
    onChild: redactor.onChild,
    mixin: getLogContext,
    level: options.level ?? resolveLevel(),
    base: {
      ...options.base,
      service: options.service ?? defaultService(),
      release: options.release ?? process.env.RELEASE,
      instance: options.instance,
      environment: options.environment,
      pid: process.pid,
    },
    timestamp: () => outside(jsonTime),
    formatters: { level: (label) => ({ level: label }), bindings: redactor.fields, log: redactor.fields },
  } satisfies pino.LoggerOptions;
}

export function createPinoLogger(
  options: Partial<LoggerOptions>,
  sharedOptions = buildPinoOptions(options),
): PinoLogger {
  const pinoOptions = {
    ...sharedOptions,
    customLevels: { success: LEVELS.success },
    useOnlyCustomLevels: false,
  };

  if (isBrowser) {
    const { onChild: _onChild, redact, ...browserOptions } = pinoOptions;

    return pino({
      ...browserOptions,
      ...(redact.paths.length > 0 ? { redact } : {}),
      timestamp: pino.stdTimeFunctions.isoTime,
      browser: {
        asObject: true,
        formatters: {
          level: pinoOptions.formatters.level,
          log(record) {
            const fields: Record<PropertyKey, unknown> = { ...pinoOptions.base, ...record };

            // JSON writes no symbols. A request that is the whole record can keep its headers under one.
            for (const symbol of Object.getOwnPropertySymbols(fields)) delete fields[symbol];

            // The `serialize` option of pino would write into the object of the caller.
            if (fields.err !== undefined) fields.err = serializeError(fields.err);

            return pinoOptions.formatters.log(fields);
          },
        },
      },
    });
  }

  const destination = options.destination ??
    ((options.pretty ?? !isProduction())
      ? createPrettyStream((line) => { process.stdout.write(line); })
      : undefined);

  const logger = pino<"success">(pinoOptions, destination);

  // The first child makes the redactor protect the bindings of all later ones, see `onChild` in redact.ts.
  logger.child({});

  return logger;
}

function createConfiguration(options: Partial<LoggerOptions>): Configuration {
  const sharedOptions = buildPinoOptions(options);

  return {
    logger: createPinoLogger(options, sharedOptions),
    config: { options: sharedOptions, destination: options.destination },
    outside: captureOutside(),
  };
}

/** Configures the shared logger until the returned function puts back what was there before. */
export function replaceConfiguration(options: Partial<LoggerOptions>): () => void {
  const state = getState();
  const own: Configuration = { ...createConfiguration(options), before: { ...state } };

  state.configured = own;
  state.fallbackLogger = undefined;

  return () => {
    if (!own.before) return;

    // Test hooks can run in the order in which they were added, so a later replacement can still be active.
    let later = state.configured;

    while (later?.before && later.before.configured !== own) later = later.before.configured;

    if (later?.before) {
      later.before = own.before;
    } else {
      state.configured = own.before.configured;
      state.fallbackLogger = own.before.fallbackLogger;
    }
    own.before = undefined;
  };
}

export function configureLogger(options: LoggerOptions): Logger {
  const state = getState();

  if (state.configured && !options.force) {
    state.configured.logger
      .child({}, { level: "warn" })
      .warn(
        { event: "logger.reconfigure.ignored" },
        "Logger is already configured",
      );

    return (configuredProxy ??= createProxy());
  }

  const next = createConfiguration(options);

  if (state.configured?.before) {
    // Change the active replacement itself. A new entry would hide it from its restore, and could come back later.
    Object.assign(state.configured, next);
  } else {
    state.configured = next;
    state.fallbackLogger = undefined;
  }

  return (configuredProxy ??= createProxy());
}

export function getActiveLogger(): PinoLogger {
  const state = getState();

  return state.configured?.logger ?? (state.fallbackLogger ??= createPinoLogger({}));
}

/** The service of the active configuration. It copies nothing, so it is cheap enough for every line. */
export function getLoggerService(): string {
  return getState().configured?.config.options.base.service ?? defaultService();
}

export function getPayloadLoggerConfig(): PayloadLoggerConfig {
  const { options, destination } = getState().configured?.config ?? {
    options: buildPinoOptions({}),
  };

  return {
    options: {
      ...options,
      level: options.level === "success" ? "warn" : options.level,
      redact: { ...options.redact, paths: [...options.redact.paths] },
      serializers: { ...options.serializers },
      hooks: { ...options.hooks },
      base: { ...options.base },
      formatters: { ...options.formatters },
    },
    ...(destination === undefined ? {} : { destination }),
  };
}
