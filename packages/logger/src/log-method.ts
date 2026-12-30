import type pino from "pino";

import type { Redactor } from "./redact.js";

import { errorMessage } from "./serialize-error.js";

type LogMethodHook = NonNullable<NonNullable<pino.LoggerOptions["hooks"]>["logMethod"]>;

let isWritingFailure = false;

/**
 * Writes a line in the place of one that could not be written, so that a log call never throws into its caller.
 * If this fails too, for example because the destination throws, there is no way left to report it.
 * A failure inside this line is dropped: a destination that logs and then throws would double the calls at each level.
 */
export function writeFailure(
  write: (fields: object, msg: string) => void,
  error: unknown,
  msg: unknown,
): void {
  if (isWritingFailure) return;

  isWritingFailure = true;
  try {
    write(
      { event: "logger.write.failed", err: error },
      typeof msg === "string" ? msg : "Log record could not be written",
    );
  } catch {
    // The caller must not fail because of its log line.
  } finally {
    isWritingFailure = false;
  }
}

/** Finds the error from which pino would take the message of the line. */
function findError(record: unknown): object | undefined {
  if (typeof record !== "object" || record === null) return undefined;
  if (record instanceof Error) return record;

  const { err, msg } = record as { err?: unknown; msg?: unknown };

  return msg === undefined && typeof err === "object" && err !== null ? err : undefined;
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
      }, error, typeof args[0] === "string" ? args[0] : args[1]);
    }
  };
}
