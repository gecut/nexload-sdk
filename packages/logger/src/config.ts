/* eslint-disable turbo/no-undeclared-env-vars -- These fallbacks are read at runtime, after the package build. */

import pino from "pino";

import type { Logger, LoggerOptions, LogLevel } from "./types.js";

import { getLogContext, isBrowser } from "./context.node.js";
import { LEVELS } from "./levels.js";
import { createLogMethod } from "./log-method.js";
import { createPrettyStream } from "./pretty.js";
import { createProxy } from "./proxy.js";
import { DEFAULT_REDACT_PATHS } from "./redact.js";
import { serializeError } from "./serialize-error.js";

type PinoLogger = pino.Logger<"success">;

export type PayloadLoggerConfig = {
  options: ReturnType<typeof buildPinoOptions>;
  destination?: LoggerOptions["destination"];
};

type LoggerState = {
  configured?: { logger: PinoLogger; config: PayloadLoggerConfig };
  fallbackLogger?: PinoLogger;
};

// Share state across every copy of this module in the process (two installed versions, separate bundles).
const stateKey = Symbol.for("@nexload-sdk/logger/state");
const runtime = globalThis as typeof globalThis & { [stateKey]?: LoggerState };

function getState(): LoggerState {
  return (runtime[stateKey] ??= {});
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

function buildPinoOptions(options: Partial<LoggerOptions>) {
  return {
    redact: { paths: [...(options.redact?.replaceDefaults ? [] : DEFAULT_REDACT_PATHS), ...(options.redact?.paths ?? [])], censor: options.redact?.censor ?? "[REDACTED]" },
    serializers: { err: serializeError },
    hooks: { logMethod: createLogMethod() },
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
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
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
    return pino({
      ...pinoOptions,
      browser: {
        asObject: true,
        serialize: ["err", "!stdSerializers.err"],
        formatters: {
          level: pinoOptions.formatters.level,
          log: (record) => ({ ...pinoOptions.base, ...record }),
        },
      },
    });
  }

  const destination = options.destination ??
    ((options.pretty ?? process.env.NODE_ENV !== "production")
      ? createPrettyStream((line) => { process.stdout.write(line); })
      : undefined);

  return pino(pinoOptions, destination);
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
