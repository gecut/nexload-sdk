import type { z } from "zod";

import type { CMSOperationContract } from "../contract/types.js";

import { createInternalError } from "../errors/built-in-errors.js";
import { CMSOperationError, isCMSOperationError } from "../errors/cms-operation-error.js";
import { parseErrorEnvelope } from "../errors/error-envelope.js";
import { createHTTPStatusError } from "../errors/http-status-error.js";
import {
  type CodecContext,
  decodeValue,
  isAsyncSchemaError
} from "../internal/codec.js";
import { CMSClientTimeoutError } from "../plugins/timeout/cms-client-timeout-error.js";
import { isTimeoutError } from "../plugins/timeout/is-timeout-error.js";

export async function parseOperationResponse (
  response: Response,
  operation: CMSOperationContract,
  { name, }: { name: string }
): Promise<unknown> {
  const context: CodecContext = { async: operation.async, name, };

  if (!response.ok) {
    throw await parseFailureResponse(
      response, operation, context
    );
  }

  try {
    const value = response.status === 204
      ? undefined
      : await response.json();

    return await decodeValue(
      operation.output, value, context
    );
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new CMSClientTimeoutError(
        undefined, error
      );
    }

    if (isCMSOperationError(error)) {
      throw error;
    }

    throw createInternalError(error);
  }
}

async function parseFailureResponse (
  response: Response,
  operation: CMSOperationContract,
  context: CodecContext
): Promise<CMSOperationError> {
  let value: unknown;

  try {
    value = await response.json();
  } catch (error) {
    if (isTimeoutError(error)) {
      return new CMSClientTimeoutError(
        undefined, error
      );
    }

    return createHTTPStatusError(response.status, error);
  }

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
