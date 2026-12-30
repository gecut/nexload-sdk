import type { PayloadRequest } from "payload";

import type { CMSOperationContract } from "../contract/types.js";
import type { CMSOperationError } from "../errors/cms-operation-error.js";
import type { CMSDefinedErrorFactories } from "../errors/types.js";
import type {
  CMSOperationAccess,
  CMSOperationHandler,
  CMSOperationMetadata,
  CMSOperationSettledEvent
} from "./types.js";

import {
  createFrameworkError,
  createInputValidationError,
  createInternalError
} from "../errors/built-in-errors.js";
import { isCMSOperationError } from "../errors/cms-operation-error.js";
import { validateDefinedError } from "../errors/defined-error.js";
import { sanitizeZodIssues } from "../errors/validation-error.js";
import { type CodecContext, encodeValue, parseValue } from "../internal/codec.js";
import { notifyObserver, reportFailure, withoutData } from "./report.js";
import { readRequestInput } from "./request-body.js";
import { createErrorResponse, createSuccessResponse } from "./responses.js";

/** What a set knows about one operation before a request arrives. */
export interface OperationEntry {
  readonly access: CMSOperationAccess
  readonly definition: CMSOperationContract
  readonly errors: CMSDefinedErrorFactories<CMSOperationContract>
  readonly handler: CMSOperationHandler<CMSOperationContract>
  readonly logFailures: boolean
  readonly maxBodyBytes: number
  readonly metadata: CMSOperationMetadata
  readonly onSettled?: (event: CMSOperationSettledEvent) => Promise<void> | void
}

/** The response, and the error that an observer gets with it. */
interface OperationOutcome {
  readonly code?: string
  readonly error?: unknown
  readonly response: Response
}

/** Runs the operation and tells the observer of the set once how it ended. */
export async function executeOperation (
  entry: OperationEntry,
  req: PayloadRequest
): Promise<Response> {
  const startedAt = performance.now();
  const { response, ...failure } = await runOperation(entry, req);

  if (entry.onSettled !== undefined) {
    void notifyObserver(entry.onSettled, {
      ...failure,
      durationMs: performance.now() - startedAt,
      operation: entry.metadata,
      req,
      status: response.status,
    });
  }

  return response;
}

async function runOperation (
  entry: OperationEntry,
  req: PayloadRequest
): Promise<OperationOutcome> {
  const { name, } = entry.metadata;
  const context: CodecContext = { async: entry.definition.async, name, };

  try {
    const allowed = await entry.access({
      operation: entry.metadata,
      req,
    });

    if (!allowed) {
      return respondWithError(
        entry, req, req.user
          ? createFrameworkError(
            "FORBIDDEN", "Forbidden"
          )
          : createFrameworkError(
            "UNAUTHORIZED", "Unauthorized"
          )
      );
    }

    let rawInput: unknown;

    try {
      rawInput = await readRequestInput(req, entry.maxBodyBytes, name);
    } catch (error) {
      return isCMSOperationError(error)
        ? respondWithError(entry, req, error)
        : respondWithFailure(entry, req, error);
    }

    const inputResult = await parseValue(
      entry.definition.input, rawInput, context
    );

    if (!inputResult.success) {
      return respondWithError(
        entry, req, createInputValidationError(
          sanitizeZodIssues(inputResult.error.issues), inputResult.error
        )
      );
    }

    const handlerResult = await entry.handler({
      errors: entry.errors,
      input: inputResult.data,
      operation: entry.metadata,
      req,
    });

    try {
      const encodedOutput = await encodeValue(
        entry.definition.output, handlerResult, context
      );

      return {
        response: createSuccessResponse(
          req, encodedOutput
        ),
      };
    } catch (error) {
      return respondWithFailure(entry, req, error);
    }
  } catch (error) {
    return respondWithThrown(entry, req, error);
  }
}

/** Only an error that the contract declares reaches the caller as it is. */
async function respondWithThrown (
  entry: OperationEntry,
  req: PayloadRequest,
  error: unknown
): Promise<OperationOutcome> {
  if (!isCMSOperationError(error) || !error.defined) {
    return respondWithFailure(entry, req, error);
  }

  try {
    const result = await validateDefinedError(
      error, entry.definition, entry.metadata.name
    );

    return "error" in result
      ? respondWithError(entry, req, result.error)
      : respondWithFailure(
        entry, req, new Error(
          `Defined error "${error.code}" was refused: ${result.reason}`, { cause: error, }
        )
      );
  } catch (schemaError) {
    return respondWithFailure(entry, req, schemaError);
  }
}

/** Answers with the error, or with a logged 500 when JSON cannot hold its data. */
function respondWithError (
  entry: OperationEntry,
  req: PayloadRequest,
  error: CMSOperationError
): OperationOutcome {
  try {
    return { code: error.code, error, response: createErrorResponse(req, error), };
  } catch (serializationError) {
    return respondWithFailure(
      entry, req, new Error(
        `Error "${error.code}" (status ${error.status}) could not be sent: JSON cannot hold its data`, { cause: serializationError, }
      )
    );
  }
}

/** Logs the cause and tells the caller only that the server failed. */
function respondWithFailure (
  entry: OperationEntry,
  req: PayloadRequest,
  cause: unknown
): OperationOutcome {
  const error = createInternalError(cause);
  const reported = withoutData(
    cause ?? new Error(`The operation threw ${String(cause)}`), "was kept from the caller"
  );

  if (entry.logFailures) {
    reportFailure(req, entry.metadata.name, reported);
  }

  return { code: error.code, error: reported, response: createErrorResponse(req, error), };
}
