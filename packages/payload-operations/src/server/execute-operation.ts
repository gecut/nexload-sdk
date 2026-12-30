import type { PayloadRequest } from "payload";

import type { CMSOperationContract } from "../contract/types.js";
import type { CMSOperationError } from "../errors/cms-operation-error.js";
import type { CMSDefinedErrorFactories } from "../errors/types.js";
import type {
  CMSOperationAccess,
  CMSOperationHandler,
  CMSOperationMetadata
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
import { reportFailure } from "./report.js";
import { readRequestInput } from "./request-body.js";
import { createErrorResponse, createSuccessResponse } from "./responses.js";

/** What a set knows about one operation before a request arrives. */
export interface OperationEntry {
  readonly access: CMSOperationAccess
  readonly definition: CMSOperationContract
  readonly errors: CMSDefinedErrorFactories<CMSOperationContract>
  readonly handler: CMSOperationHandler<CMSOperationContract>
  readonly maxBodyBytes: number
  readonly metadata: CMSOperationMetadata
}

export async function executeOperation (
  entry: OperationEntry,
  req: PayloadRequest
): Promise<Response> {
  const { name, } = entry.metadata;
  const context: CodecContext = { async: entry.definition.async, name, };

  try {
    const allowed = await entry.access({
      operation: entry.metadata,
      req,
    });

    if (!allowed) {
      return respondWithError(
        req, name, req.user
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
        ? respondWithError(req, name, error)
        : respondWithFailure(req, name, error);
    }

    const inputResult = await parseValue(
      entry.definition.input, rawInput, context
    );

    if (!inputResult.success) {
      return respondWithError(
        req, name, createInputValidationError(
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

      return createSuccessResponse(
        req, encodedOutput
      );
    } catch (error) {
      return respondWithFailure(req, name, error);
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
): Promise<Response> {
  const { name, } = entry.metadata;

  if (!isCMSOperationError(error) || !error.defined) {
    return respondWithFailure(req, name, error);
  }

  try {
    const result = await validateDefinedError(
      error, entry.definition, name
    );

    return "error" in result
      ? respondWithError(req, name, result.error)
      : respondWithFailure(
        req, name, new Error(
          `Defined error "${error.code}" was refused: ${result.reason}`, { cause: error, }
        )
      );
  } catch (schemaError) {
    return respondWithFailure(req, name, schemaError);
  }
}

/** Answers with the error, or with a logged 500 when JSON cannot hold its data. */
function respondWithError (
  req: PayloadRequest,
  name: string,
  error: CMSOperationError
): Response {
  try {
    return createErrorResponse(req, error);
  } catch (serializationError) {
    return respondWithFailure(req, name, serializationError);
  }
}

/** Logs the cause and tells the caller only that the server failed. */
function respondWithFailure (
  req: PayloadRequest,
  name: string,
  cause: unknown
): Response {
  const error = createInternalError(cause);

  reportFailure(
    req, name, cause ?? error
  );

  return createErrorResponse(
    req, error
  );
}
