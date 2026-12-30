import type { z } from "zod";

import type { Opener } from "@nexload-sdk/seal/open";

import { isSealError } from "@nexload-sdk/seal/open";

import { assertTimerMs, withDeadline } from "./deadline.js";

export { isAbortLike, withDeadline } from "./deadline.js";
export { createWorkerLoop } from "./worker-loop.js";
export type { WorkerLoop, WorkerLoopOptions, WorkerPassRecord, WorkerPassResult, WorkerStatus, WorkerStopOptions } from "./worker-loop.js";

/**
 * The only parts of an adapter error that may be logged: its name and, when it is a short
 * upper-case code, its `code`. An adapter error's message, cause or attached payload can quote
 * credentials or provider data, so the raw error never reaches the log.
 */
export function adapterErrorFields(error: unknown): { name: string; code?: string } {
  if (!(error instanceof Error)) return { name: typeof error };

  const code = (error as { code?: unknown }).code;

  return { name: error.name, ...(typeof code === "string" && /^[A-Z][A-Z0-9_]{1,99}$/.test(code) ? { code } : {}) };
}

/**
 * A defined CMS operation error carries one of the package's error codes; `make` turns it into the
 * package's own error so hosts handle one error type. Anything else (network, undefined server
 * errors, an error that already is the package's) is returned unchanged.
 */
export function translateDefinedError<C extends string>(error: unknown, known: Readonly<Record<C, unknown>>, make: (code: C, cause: Error) => Error, isOwn: (error: unknown) => boolean): unknown {
  if (isOwn(error) || !(error instanceof Error)) return error;

  const { code, defined } = error as { code?: unknown; defined?: unknown };

  if (defined === true && typeof code === "string" && Object.hasOwn(known, code)) return make(code as C, error);

  return error;
}

/**
 * A function that awaits a CMS operation and rethrows its error through `toError`. The operation is a started
 * promise, or a function that gets a signal. The signal aborts at the deadline, so the function can end the
 * request; a started promise is only abandoned.
 *
 * With `options`, a call that has not settled after `timeoutMs` rejects with `onTimeout(timeoutMs)`, which does
 * not go through `toError`. The CMS may still finish the operation: a timeout does not say that it did not happen.
 * Without `options` a call has no deadline, and the signal of a function never aborts.
 *
 * A `timeoutMs` that a timer cannot hold throws a `RangeError` here, not at the first call.
 *
 * The return type has no name of its own: a consumer's `.d.ts` would import that name from this private package.
 */
export function createCmsCaller(
  toError: (error: unknown) => unknown,
  options?: { timeoutMs: number; onTimeout: (ms: number) => Error },
): <T>(operation: Promise<T> | ((signal: AbortSignal) => Promise<T>)) => Promise<T> {
  // Copied, so a later change of `options` cannot undo the check.
  const deadline = options && { ...options };

  if (deadline) assertTimerMs("timeoutMs", deadline.timeoutMs);

  return (operation) => {
    const run = async (signal: AbortSignal) => {
      try {
        return await (typeof operation === "function" ? operation(signal) : operation);
      } catch (error) {
        // Translate and rethrow; the caller decides whether and how to log.
        throw toError(error);
      }
    };

    return deadline ? withDeadline(deadline.timeoutMs, run, deadline.onTimeout) : run(new AbortController().signal);
  };
}

export type CredentialsFailure = "INVALID_CREDENTIALS_MISSING" | "INVALID_CREDENTIALS_SCHEMA" | "SEAL_INVALID" | "SEAL_KEY_UNKNOWN";

/**
 * Opens and validates a method's or provider's sealed credentials. `fail` builds the package's error
 * for each failure. Seal and schema errors are dropped on purpose (no cause): their messages or issues
 * can quote key or plaintext values.
 */
export async function openCredentials(options: {
  opener: Pick<Opener, "open">;
  schema: z.ZodType;
  sealed: string | null;
  fail: (code: CredentialsFailure) => Error;
}): Promise<Record<string, unknown>> {
  const { opener, schema, sealed, fail } = options;

  if (sealed === null) throw fail("INVALID_CREDENTIALS_MISSING");

  let opened: unknown;

  try {
    opened = await opener.open(sealed);
  } catch (error) {
    if (isSealError(error)) throw fail(error.code === "SEAL_KEY_UNKNOWN" ? "SEAL_KEY_UNKNOWN" : "SEAL_INVALID");

    throw error;
  }

  const parsed = schema.safeParse(opened);

  if (!parsed.success) throw fail("INVALID_CREDENTIALS_SCHEMA");

  return parsed.data as Record<string, unknown>;
}
