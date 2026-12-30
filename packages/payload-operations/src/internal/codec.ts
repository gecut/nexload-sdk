import { z } from "zod";

type MaybePromise<T> = Promise<T> | T;
type RunParams = Pick<z.core.ParseContext, "jitless">;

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
      (params) => schema.safeParse(
        value, params
      ), context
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
      (params) => z.encode(
        schema, value, params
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
      (params) => z.decode(
        schema, value, params
      ), context
    );
}

/** Tells a contract that misses `async: true` from a value that does not fit its schema. */
export function isAsyncSchemaError (error: unknown): error is TypeError {
  return error instanceof TypeError && isZodAsyncError(error.cause);
}

/**
 * There is no fallback to the asynchronous form: it would run every refinement a second time and
 * leave the promise of the first run without an owner.
 */
function runSync<T> (
  run: (params?: RunParams) => T,
  context: CodecContext
): T {
  let asyncError: unknown;

  try {
    return run();
  } catch (error) {
    asyncError = findZodAsyncError(
      run, error
    );

    if (asyncError === undefined) {
      throw error;
    }
  }

  throw new TypeError(
    `Operation "${context.name}" has an asynchronous schema. Set async: true in operation().`, { cause: asyncError, }
  );
}

/**
 * The object parser that Zod compiles does not look for promises. When a property has an
 * asynchronous codec or transform, it fails with a plain `TypeError`, just as a bug in a
 * synchronous one can. Only a run of the interpreted parser tells the two apart. It runs the schema
 * a second time, so it is left to calls that have already failed in this way.
 */
function findZodAsyncError (
  run: (params: RunParams) => unknown,
  error: unknown
): unknown {
  if (isZodAsyncError(error)) {
    return error;
  }

  if (!(error instanceof TypeError)) {
    return undefined;
  }

  try {
    run({ jitless: true, });
  } catch (interpretedError) {
    return isZodAsyncError(interpretedError) ? interpretedError : undefined;
  }

  return undefined;
}

/**
 * Compares the message, not the class: the schema of a contract can come from a second installed
 * copy of Zod. The error has no name or code of its own.
 */
function isZodAsyncError (error: unknown): boolean {
  return error instanceof Error && error.message === new z.core.$ZodAsyncError().message;
}
