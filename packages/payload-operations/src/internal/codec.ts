import { z } from "zod";

type MaybePromise<T> = Promise<T> | T;

/** What a schema call needs to know about the operation that owns the schema. */
export interface CodecContext {
  /** `true` runs the asynchronous form of Zod, `false` the synchronous one. */
  readonly async: boolean
  /** Operation name for messages, for example `orders.create`. */
  readonly name: string
}

/** Validates a value and runs its transforms. */
export function parseValue (
  schema: z.ZodType,
  value: unknown,
  context: CodecContext
): MaybePromise<z.ZodSafeParseResult<unknown>> {
  return context.async
    ? schema.safeParseAsync(value)
    : runSync(
      () => schema.safeParse(value), context
    );
}

/** Turns a runtime value into its JSON form. */
export function encodeValue (
  schema: z.ZodType,
  value: unknown,
  context: CodecContext
): MaybePromise<unknown> {
  return context.async
    ? z.encodeAsync(
      schema, value
    )
    : runSync(
      () => z.encode(
        schema, value
      ), context
    );
}

/** Turns a JSON value into its runtime form. */
export function decodeValue (
  schema: z.ZodType,
  value: unknown,
  context: CodecContext
): MaybePromise<unknown> {
  return context.async
    ? z.decodeAsync(
      schema, value
    )
    : runSync(
      () => z.decode(
        schema, value
      ), context
    );
}

/** Tells a contract that misses `async: true` from a value that does not fit its schema. */
export function isAsyncSchemaError (error: unknown): error is TypeError {
  return error instanceof TypeError && error.cause instanceof z.core.$ZodAsyncError;
}

/**
 * There is no fallback to the asynchronous form: it would run every refinement a second time and
 * leave the promise of the first run without an owner.
 */
function runSync<T> (
  run: () => T,
  context: CodecContext
): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof z.core.$ZodAsyncError) {
      throw new TypeError(
        `Operation "${context.name}" has an asynchronous schema. Set async: true in operation().`, { cause: error, }
      );
    }

    throw error;
  }
}
