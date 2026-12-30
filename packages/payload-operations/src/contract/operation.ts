import type { z } from "zod";

import type {
  CMSOperation,
  CMSOperationErrorDefinitions
} from "./types.js";

import { CMS_OPERATION_SYMBOL } from "../internal/symbols.js";
import {
  assertErrorDefinitions,
  isRecord
} from "./validation.js";

const EMPTY_ERRORS = Object.freeze({});

export function operation<
  const TInput extends z.ZodType,
  const TOutput extends z.ZodType,
  const TErrors extends CMSOperationErrorDefinitions = Readonly<
    Record<string, never>
  >
> (definition: {
  /**
   * Set it to `true` when a refinement, a transform or a codec of the operation returns a promise.
   * Without it the schemas run synchronously, which is faster, and such a schema fails the call.
   */
  async?: boolean
  errors?: TErrors
  input: TInput
  output: TOutput
  // `NoInfer`: inside an operations tree, the type of the tree must not stand in for missing errors.
}): CMSOperation<TInput, TOutput, NoInfer<TErrors>> {
  if (!isRecord(definition)) {
    throw new TypeError("Operation definition must be an object.");
  }

  assertSchema(
    definition.input, "input"
  );
  assertSchema(
    definition.output, "output"
  );

  const isAsync: unknown = definition.async === undefined ? false : definition.async;

  if (typeof isAsync !== "boolean") {
    throw new TypeError("Operation async must be a boolean.");
  }

  const errors = (definition.errors ?? EMPTY_ERRORS) as TErrors;
  assertErrorDefinitions(errors);

  return Object.freeze({
    [CMS_OPERATION_SYMBOL]: true as const,
    async: isAsync,
    errors,
    input: definition.input,
    output: definition.output,
  });
}

function assertSchema (
  value: unknown, property: string
): asserts value is z.ZodType {
  if (
    !isRecord(value)
    || typeof value.safeParseAsync !== "function"
  ) {
    throw new TypeError(`Operation ${property} must be a Zod schema.`);
  }
}
