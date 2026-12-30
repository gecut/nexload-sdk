import type { z } from "zod";

import type {
  CMSOperationContract,
  CMSOperationErrorDefinition
} from "../contract/types.js";
import type { CMSDefinedErrorFactories } from "./types.js";

import {
  type CodecContext,
  encodeValue,
  isAsyncSchemaError
} from "../internal/codec.js";
import { CMSOperationError } from "./cms-operation-error.js";

export function createDefinedErrorFactories<
  TOperation extends CMSOperationContract
> (operation: TOperation): CMSDefinedErrorFactories<TOperation> {
  const factories = Object.create(null) as Record<
    string,
    (options?: {
      cause?: unknown
      data?: unknown
    }) => CMSOperationError<string, unknown, true>
  >;

  for (const [
    code,
    definition
  ] of Object.entries(operation.errors)) {
    Object.defineProperty(
      factories, code, {
        configurable: false,
        enumerable: true,
        value: (options: {
          cause?: unknown
          data?: unknown
        } = {}) => new CMSOperationError({
          cause: options.cause,
          code,
          data: options.data,
          defined: true,
          message: definition.message,
          status: definition.status,
        }),
        writable: false,
      }
    );
  }

  return Object.freeze(factories) as CMSDefinedErrorFactories<TOperation>;
}

/**
 * Rejects only when the data schema is asynchronous and the operation does not say so. Any other
 * mismatch between the error and the contract resolves to `undefined`.
 */
export async function validateDefinedError (
  error: CMSOperationError,
  operation: CMSOperationContract,
  name: string
): Promise<CMSOperationError<string, unknown, true> | undefined> {
  if (!error.defined) {
    return undefined;
  }

  const definition = operation.errors[error.code];

  if (
    definition === undefined
    || definition.status !== error.status
    || definition.message !== error.message
  ) {
    return undefined;
  }

  const parsedData = await parseDefinedErrorData(
    definition, error.data, { async: operation.async, name, }
  );

  if (!parsedData.success) {
    return undefined;
  }

  return new CMSOperationError({
    cause: error.cause,
    code: error.code,
    data: parsedData.data,
    defined: true,
    message: definition.message,
    status: definition.status,
  });
}

async function parseDefinedErrorData (
  definition: CMSOperationErrorDefinition<z.ZodType | undefined>,
  data: unknown,
  context: CodecContext
): Promise<
  | { data: unknown, success: true }
  | { success: false }
> {
  if (definition.data === undefined) {
    return data === undefined
      ? { data: undefined, success: true, }
      : { success: false, };
  }

  try {
    const encoded = await encodeValue(
      definition.data, data, context
    );

    return { data: encoded, success: true, };
  } catch (error) {
    if (isAsyncSchemaError(error)) {
      throw error;
    }

    return { success: false, };
  }
}
