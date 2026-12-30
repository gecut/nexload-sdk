import { z } from "zod";

import type { CMSOperationContract } from "../contract/types.js";
import type { CMSDefinedErrorFactories } from "./types.js";

import { encodeValue, isAsyncSchemaError } from "../internal/codec.js";
import { CMSOperationError } from "./cms-operation-error.js";
import { sanitizeZodIssues } from "./validation-error.js";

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

type DefinedErrorValidation
  = | { readonly error: CMSOperationError<string, unknown, true> }
    | { readonly reason: string };

/**
 * Compares a thrown error with the contract and encodes its data. A mismatch resolves to a `reason`
 * for the log, which never holds the data. Rejects only when the data schema is asynchronous and the
 * operation does not say so.
 */
export async function validateDefinedError (
  error: CMSOperationError,
  operation: CMSOperationContract,
  name: string
): Promise<DefinedErrorValidation> {
  const definition = Object.hasOwn(operation.errors, error.code)
    ? operation.errors[error.code]
    : undefined;

  if (!error.defined || definition === undefined) {
    return { reason: "the contract does not declare it", };
  }

  if (definition.status !== error.status) {
    return { reason: `its status is ${error.status}, the contract declares ${definition.status}`, };
  }

  if (definition.message !== error.message) {
    return { reason: "its message is not the one of the contract", };
  }

  let data: unknown;

  if (definition.data !== undefined) {
    try {
      data = await encodeValue(
        definition.data, error.data, { async: operation.async, name, }
      );
    } catch (schemaError) {
      if (isAsyncSchemaError(schemaError)) {
        throw schemaError;
      }

      return { reason: describeDataError(schemaError), };
    }
  } else if (error.data !== undefined) {
    return { reason: "the contract declares no data for it", };
  }

  return {
    error: new CMSOperationError({
      cause: error.cause,
      code: error.code,
      data,
      defined: true,
      message: definition.message,
      status: definition.status,
    }),
  };
}

/** The message of an error that a codec throws can hold the value, so only the name of that error is given. */
function describeDataError (error: unknown): string {
  if (error instanceof z.core.$ZodError) {
    const issues = sanitizeZodIssues(error.issues).map(({ message, path, }) => (path.length === 0
      ? `: ${message}`
      : ` at "${path.join(".")}": ${message}`));

    return `data is invalid${issues.join(";")}`;
  }

  return `its data schema threw ${error instanceof Error ? error.name : typeof error}`;
}
