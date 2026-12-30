import type { z } from "zod";

import type { CMSOperationContract } from "../contract/types.js";

import { createInternalError } from "../errors/built-in-errors.js";
import { CMSOperationError, isCMSOperationError } from "../errors/cms-operation-error.js";
import { isControlFlowError } from "../errors/control-flow.js";
import { parseErrorEnvelope } from "../errors/error-envelope.js";
import { createHTTPStatusError } from "../errors/http-status-error.js";
import {
  type CodecContext,
  decodeValue,
  isAsyncSchemaError
} from "../internal/codec.js";
import { CMSClientTimeoutError } from "../plugins/timeout/cms-client-timeout-error.js";
import { isTimeoutError } from "../plugins/timeout/is-timeout-error.js";

export interface OperationResponseContext {
  readonly name: string
  /** The signal of the caller, as the transport got it. */
  readonly signal?: AbortSignal | null
}

export async function parseOperationResponse (
  response: Response,
  operation: CMSOperationContract,
  { name, signal, }: OperationResponseContext
): Promise<unknown> {
  const context: CodecContext = { async: operation.async, name, };
  const value = response.status === 204
    ? undefined
    : await readBody(
      response, signal
    );

  if (!response.ok) {
    throw await createResponseError(
      response, value, operation, context
    );
  }

  try {
    return await decodeValue(
      operation.output, value, context
    );
  } catch (error) {
    throw createInternalError(error);
  }
}

/**
 * Only this step can end in a timeout or an abort. Before the headers arrive, `fetch` rejects with
 * the reason of the signal, so an abort while the body loads does the same. An error that Next.js
 * throws to steer a render passes through.
 */
async function readBody (
  response: Response,
  signal: AbortSignal | null | undefined
): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    if (isControlFlowError(error)) {
      throw error;
    }

    if (isTimeoutError(error)) {
      throw new CMSClientTimeoutError(
        undefined, error
      );
    }

    signal?.throwIfAborted();

    if (isCMSOperationError(error)) {
      throw error;
    }

    throw createHTTPStatusError(
      response.status, error
    );
  }
}

async function createResponseError (
  response: Response,
  value: unknown,
  operation: CMSOperationContract,
  context: CodecContext
): Promise<CMSOperationError> {
  const envelope = parseErrorEnvelope(value);

  if (
    envelope === undefined
    || envelope.status !== response.status
  ) {
    return createHTTPStatusError(response.status, value);
  }

  if (!envelope.defined) {
    return new CMSOperationError({
      code: envelope.code,
      data: envelope.data,
      defined: false,
      message: envelope.message,
      status: envelope.status,
    });
  }

  const definition = operation.errors[envelope.code];

  if (
    definition === undefined
    || definition.status !== envelope.status
  ) {
    return createHTTPStatusError(response.status, value);
  }

  const data = await parseDefinedData(
    definition.data, envelope.data, context
  );

  if (!data.success) {
    // A contract that misses `async: true` is a mistake of this side, not an answer of the server.
    return isAsyncSchemaError(data.error)
      ? createInternalError(data.error)
      : createHTTPStatusError(response.status, value);
  }

  return new CMSOperationError({
    code: envelope.code,
    data: data.data,
    defined: true,
    message: definition.message,
    status: definition.status,
  });
}

async function parseDefinedData (
  schema: z.ZodType | undefined,
  value: unknown,
  context: CodecContext
): Promise<
  | { data: unknown, success: true }
  | { error?: unknown, success: false }
> {
  if (schema === undefined) {
    return value === undefined
      ? { data: undefined, success: true, }
      : { success: false, };
  }

  try {
    const data = await decodeValue(
      schema, value, context
    );

    return { data, success: true, };
  } catch (error) {
    return { error, success: false, };
  }
}
