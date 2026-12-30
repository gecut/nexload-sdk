import type pino from "pino";

import type { Redactor } from "./redact.js";

import { findSymbol } from "./custom-paths.js";
import { FORMATTERS, SERIALIZERS } from "./redact.js";
import { errorMessage, serializeError } from "./serialize-error.js";

type LogMethodHook = NonNullable<NonNullable<pino.LoggerOptions["hooks"]>["logMethod"]>;

type WriteLine = (fields: object, msg: string) => void;

const FAILURE_MESSAGE = "Log record could not be written";

let isWritingFailure = false;

/**
 * Writes a line in the place of one that could not be written, so that a log call never throws into its caller.
 * What made the line fail can also be a part of the logger, so `writeWithout` tries again without these parts.
 * If this fails too, for example because the destination throws, there is no way left to report it.
 * A failure inside this line is dropped: a destination that logs and then throws would double the calls at each level.
 */
export function writeFailure(write: WriteLine, writeWithout: WriteLine, error: unknown, msg: unknown): void {
  if (isWritingFailure) return;

  const fields = { event: "logger.write.failed", err: error };
  const text = typeof msg === "string" ? msg : FAILURE_MESSAGE;

  isWritingFailure = true;
  try {
    try {
      // Pino can change the fields.
      write({ ...fields }, text);
    } catch {
      writeWithout(fields, text);
    }
  } catch {
    // The caller must not fail because of its log line.
  } finally {
    isWritingFailure = false;
  }
}

/**
 * Writes a line of primitive values without the functions that a caller can give to pino: the mixin with the request
 * context, the serializers and the log formatter. The bindings of the logger and the redaction paths still apply.
 */
function writeBare(logger: object, method: (this: never, ...args: never[]) => void, fields: object, msg: string): void {
  const options = logger as Record<symbol, object | undefined>;
  const bare = Object.create(logger) as Record<symbol, unknown>;
  const mixin = findSymbol(logger, "pino.mixin");
  const messageKey = findSymbol(logger, "pino.messageKey");
  const serializers = options[SERIALIZERS] ?? {};

  if (mixin) bare[mixin] = undefined;
  bare[SERIALIZERS] = {};
  bare[FORMATTERS] = { ...options[FORMATTERS], log: undefined };

  // A serializer of the message can be there to censor it.
  const isSerialized = messageKey !== undefined && String(options[messageKey]) in serializers;

  Reflect.apply(method, bare, [fields, isSerialized ? FAILURE_MESSAGE : msg]);
}

function hasMessage(error: object): boolean {
  try {
    return (error as { message?: unknown }).message !== undefined;
  } catch {
    // Pino would fail on it too, so it needs a message.
    return true;
  }
}

/** Finds the error from which pino would take the message of the line. An `err` without a message gives none. */
function findError(record: unknown): object | undefined {
  if (typeof record !== "object" || record === null) return undefined;
  if (record instanceof Error) return record;

  const { err, msg } = record as { err?: unknown; msg?: unknown };

  return msg === undefined && typeof err === "object" && err !== null && hasMessage(err) ? err : undefined;
}

/**
 * Without an explicit message pino writes the raw message of the error as `msg`, with no limit and with the
 * parameters of a failed query. This hook gives pino the message of the serialized error instead.
 * Pino also writes the other arguments into the message, so they are censored here.
 * A line that cannot be written is replaced, see `writeFailure`.
 * It lives in the pino options, so Payload's own logger has it too.
 */
export function createLogMethod(redactor: Redactor): LogMethodHook {
  return function logMethod(args, method) {
    try {
      redactor.run(this, () => {
        if (args[1] === undefined) {
          const error = findError(args[0]);

          if (error) args[1] = errorMessage(error);
        }

        const isMessage = args.length === 2 && typeof args[0] !== "string";

        for (let index = 1; index < args.length; index++) {
          if (typeof args[index] === "object") args[index] = redactor.argument(args[index], isMessage);
        }

        method.apply(this, args);
      });
    } catch (error) {
      writeFailure((fields, msg) => {
        redactor.run(this, () => { method.call(this, fields, msg); });
      }, (fields, msg) => {
        writeBare(this, method, { ...fields, err: serializeError(error) }, msg);
      }, error, typeof args[0] === "string" ? args[0] : args[1]);
    }
  };
}
