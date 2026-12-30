import type pino from "pino";

import type { Redactor } from "./redact.js";

import { errorMessage } from "./serialize-error.js";

type LogMethodHook = NonNullable<NonNullable<pino.LoggerOptions["hooks"]>["logMethod"]>;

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
 * It lives in the pino options, so Payload's own logger has it too.
 */
export function createLogMethod(redactor: Redactor): LogMethodHook {
  return function logMethod(args, method) {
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
  };
}
