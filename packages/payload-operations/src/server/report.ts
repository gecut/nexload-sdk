import type { PayloadRequest } from "payload";

import type { CMSOperationSettledEvent } from "./types.js";

import { isCMSOperationError } from "../errors/cms-operation-error.js";

/** Logs the failure behind a 500 response. Other statuses are expected outcomes and are not logged. */
export function reportFailure (
  req: PayloadRequest,
  name: string,
  error: unknown
): void {
  logError(
    req, {
      err: error,
      event: "payload_operations.operation.failed",
      operation: name,
      outcome: "failure",
    }, "Operation failed"
  );
}

/** Calls the observer. The caller does not wait for it, so this function never rejects. */
export async function notifyObserver (
  onSettled: (event: CMSOperationSettledEvent) => Promise<void> | void,
  event: CMSOperationSettledEvent
): Promise<void> {
  try {
    await onSettled(event);
  } catch (error) {
    logError(
      event.req, {
        err: withoutData(error, "was thrown by the observer"),
        event: "payload_operations.observer.failed",
        operation: event.operation.name,
        outcome: "failure",
      }, "Operation observer failed"
    );
  }
}

/**
 * A logger writes each own field of an error, so `data` would end up in the log. Of a cause it writes only the message
 * and the stack.
 */
export function withoutData (
  error: unknown,
  note: string
): unknown {
  return isCMSOperationError(error)
    ? new Error(
      `Error "${error.code}" (status ${error.status}) ${note}`, { cause: error, }
    )
    : error;
}

/** Writes through Payload's logger. Logging never changes the response. */
function logError (
  req: PayloadRequest,
  fields: object,
  message: string
): void {
  try {
    const payload = req.payload as { logger?: { error?: unknown } } | undefined;
    const logger = payload?.logger;

    if (typeof logger?.error !== "function") {
      return;
    }

    (logger.error as (fields: object, message: string) => void).call(
      logger, fields, message
    );
  } catch {
    // Logging must never change the response.
  }
}
