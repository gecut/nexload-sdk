/* eslint-disable turbo/no-undeclared-env-vars -- These fallbacks are read at runtime, after the package build. */

import pino from "pino";

import type { Outside } from "./context.node.js";
import type { Logger, LoggerOptions, LogLevel } from "./types.js";

import { captureOutside, getLogContext, isBrowser } from "./context.node.js";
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

type LoggerState = {
  // An installed older copy writes no `outside`.
  configured?: { logger: PinoLogger; config: PayloadLoggerConfig; outside?: Outside };
  fallbackLogger?: PinoLogger;
};

// Share state across every copy of this module in the process (two installed versions, separate bundles).
const stateKey = Symbol.for("@nexload-sdk/logger/state");
const runtime = globalThis as typeof globalThis & { [stateKey]?: LoggerState };

function getState(): LoggerState {
  return (runtime[stateKey] ??= {});
}

// Taken once when the module loads, never in a log call: that would keep the stores of one request alive.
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

  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

/** Runs only the redaction of pino on a record, for values that need it before pino gets the line. */
function createPathCensor(redact: { paths: string[]; censor: string }): (record: Record<string, unknown>) => void {
  let censoring: pino.Logger | undefined;

  return (record) => {
    censoring ??= pino({
      redact,
      level: "info",
      browser: { asObject: true, write: (censored) => { JSON.stringify(censored); } },
    }, { write() {} });
    censoring.info(record);
  };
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
      service: options.service ?? process.env.SERVICE_NAME ?? "unknown",
      release: options.release ?? process.env.RELEASE,
      instance: options.instance,
      environment: options.environment,
      pid: process.pid,
    },
    timestamp: () => outside(pino.stdTimeFunctions.isoTime),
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
      browser: {
        asObject: true,
        serialize: ["err", "!stdSerializers.err"],
        formatters: {
          level: pinoOptions.formatters.level,
          log: (record) => pinoOptions.formatters.log({ ...pinoOptions.base, ...record }),
        },
      },
    });
  }

  const destination = options.destination ??
    ((options.pretty ?? process.env.NODE_ENV !== "production")
      ? createPrettyStream((line) => { process.stdout.write(line); })
      : undefined);

  const logger = pino<"success">(pinoOptions, destination);

  // The first child makes the redactor protect the bindings of all later ones, see `onChild` in redact.ts.
  logger.child({});

  return logger;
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

  const sharedOptions = buildPinoOptions(options);
  state.configured = {
    logger: createPinoLogger(options, sharedOptions),
    config: { options: sharedOptions, destination: options.destination },
    outside: captureOutside(),
  };
  state.fallbackLogger = undefined;

  return (configuredProxy ??= createProxy());
}

export function getActiveLogger(): PinoLogger {
  const state = getState();

  return state.configured?.logger ?? (state.fallbackLogger ??= createPinoLogger({}));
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
