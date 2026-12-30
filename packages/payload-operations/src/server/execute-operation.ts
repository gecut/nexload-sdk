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
  const context: CodecContext = {
    async: entry.definition.async,
    name: entry.metadata.name,
  };

  try {
    const allowed = await entry.access({
      operation: entry.metadata,
      req,
    });

    if (!allowed) {
      return createErrorResponse(
        req, req.user
          ? createFrameworkError(
            "FORBIDDEN", "Forbidden"
          )
          : createFrameworkError(
            "UNAUTHORIZED", "Unauthorized"
          )
      );
    }

    const rawInput = await parseRequestInput(req, entry.maxBodyBytes);
    const inputResult = await parseValue(
      entry.definition.input, rawInput, context
    );

    if (!inputResult.success) {
      return createErrorResponse(
        req, createInputValidationError(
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
    let encodedOutput: unknown;

    try {
      encodedOutput = await encodeValue(
        entry.definition.output, handlerResult, context
      );
    } catch (error) {
      const internalError = createInternalError(error);

      reportInternalError(entry, req, internalError);

      return createErrorResponse(
        req, internalError
      );
    }

    return createSuccessResponse(
      req, encodedOutput
    );
  } catch (error) {
    const normalizedError = await normalizeHandlerError(
      error, entry.definition, entry.metadata.name
    );

    reportInternalError(entry, req, normalizedError);

    return createErrorResponse(
      req, normalizedError
    );
  }
}

/**
 * Logs the original failure behind a 500 response. Other statuses are expected
 * outcomes and are not logged. Logging never changes the response.
 */
function reportInternalError (
  entry: OperationEntry,
  req: PayloadRequest,
  error: CMSOperationError
): void {
  if (error.code !== "INTERNAL_SERVER_ERROR") {
    return;
  }

  try {
    const payload = req.payload as { logger?: { error?: unknown } } | undefined;
    const logger = payload?.logger;

    if (typeof logger?.error !== "function") {
      return;
    }

    (logger.error as (fields: object, message: string) => void).call(
      logger,
      {
        err: error.cause ?? error,
        event: "payload_operations.operation.failed",
        operation: entry.metadata.name,
        outcome: "failure",
      },
      "Operation failed"
    );
  } catch {
    // Logging must never change the response.
  }
}

async function parseRequestInput (
  req: PayloadRequest,
  maxBodyBytes: number
): Promise<unknown> {
  const contentLengthHeader = req.headers.get("content-length");

  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader.trim());

    if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
      throw createFrameworkError(
        "PAYLOAD_TOO_LARGE", "Request payload exceeds size limit."
      );
    }
  }

  let body: string;
  const rawBody = req.body as unknown;

  if (
    rawBody !== null
    && rawBody !== undefined
    && typeof (rawBody as { getReader?: unknown }).getReader === "function"
  ) {
    body = await readBodyStream(rawBody as ReadableStream<Uint8Array>, maxBodyBytes);
  } else {
    const readText = req.text as unknown;

    if (typeof readText !== "function") {
      throw createFrameworkError(
        "BAD_REQUEST", "Request body is unavailable."
      );
    }

    body = await (readText as () => Promise<string>).call(req);
    const bodyBytes = typeof Buffer !== "undefined"
      ? Buffer.byteLength(body, "utf8")
      : new TextEncoder().encode(body).byteLength;

    if (bodyBytes > maxBodyBytes) {
      throw createFrameworkError(
        "PAYLOAD_TOO_LARGE", "Request payload exceeds size limit."
      );
    }
  }

  if (body.length === 0) {
    return undefined;
  }

  const contentType = req.headers.get("Content-Type");

  if (
    contentType === null
    || !contentType.toLowerCase().startsWith("application/json")
  ) {
    throw createFrameworkError(
      "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json."
    );
  }

  try {
    return JSON.parse(body) as unknown;
  } catch (error) {
    throw createFrameworkError(
      "BAD_REQUEST", "Malformed JSON request body.", { cause: error, }
    );
  }
}

async function readBodyStream (
  bodyStream: ReadableStream<Uint8Array>,
  maxBodyBytes: number
): Promise<string> {
  const reader = bodyStream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      const chunkBytes = toUint8Array(value);
      totalBytes += chunkBytes.byteLength;

      if (totalBytes > maxBodyBytes) {
        try {
          await reader.cancel();
        } catch {
          // Ignore stream cancellation errors
        }
        throw createFrameworkError(
          "PAYLOAD_TOO_LARGE", "Request payload exceeds size limit."
        );
      }

      chunks.push(chunkBytes);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignored
    }
  }

  if (chunks.length === 0) {
    return "";
  }

  if (chunks.length === 1) {
    return new TextDecoder().decode(chunks[0]);
  }

  const totalLength = chunks.reduce((acc, chunk) => acc + chunk.byteLength, 0);
  const fullBuffer = new Uint8Array(totalLength);
  let offset = 0;

  for (const chunk of chunks) {
    fullBuffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(fullBuffer);
}

function toUint8Array (value: unknown): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }

  if (typeof value === "string") {
    return new TextEncoder().encode(value);
  }

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }

  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }

  throw createFrameworkError(
    "BAD_REQUEST", "Unsupported request body chunk."
  );
}

async function normalizeHandlerError (
  error: unknown,
  operation: CMSOperationContract,
  name: string
) {
  if (isCMSOperationError(error)) {
    if (!error.defined) {
      const safeCodes = new Set([
        "BAD_REQUEST",
        "PAYLOAD_TOO_LARGE",
        "UNSUPPORTED_MEDIA_TYPE"
      ]);

      return safeCodes.has(error.code)
        ? error
        : createInternalError(error);
    }

    try {
      const definedError = await validateDefinedError(
        error, operation, name
      );

      if (definedError !== undefined) {
        return definedError;
      }
    } catch (schemaError) {
      return createInternalError(schemaError);
    }
  }

  return createInternalError(error);
}
