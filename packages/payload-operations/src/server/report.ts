import type { PayloadRequest } from "payload";

import { isCMSOperationError } from "../errors/cms-operation-error.js";

/**
 * Logs the failure behind a 500 response. Other statuses are expected outcomes and are not logged.
 * Logging never changes the response.
 */
export function reportFailure (
  req: PayloadRequest,
  name: string,
  error: unknown
): void {
  try {
    const payload = req.payload as { logger?: { error?: unknown } } | undefined;
    const logger = payload?.logger;

    if (typeof logger?.error !== "function") {
      return;
    }

    (logger.error as (fields: object, message: string) => void).call(
      logger,
      {
        err: withoutData(error),
        event: "payload_operations.operation.failed",
        operation: name,
        outcome: "failure",
      },
      "Operation failed"
    );
  } catch {
    // Logging must never change the response.
  }
}

/**
 * A logger writes each own field of an error, so `data` would end up in the log. Of a cause it writes only the message
 * and the stack.
 */
function withoutData (error: unknown): unknown {
  return isCMSOperationError(error)
    ? new Error(
      `Error "${error.code}" (status ${error.status}) was kept from the caller`, { cause: error, }
    )
    : error;
}
