import type { z } from "zod";

import type { Logger } from "@nexload-sdk/logger";
import type { Opener } from "@nexload-sdk/seal/open";

import { isSealError } from "@nexload-sdk/seal/open";

export type WorkerLoopOptions = {
  /** Time between the end of one scheduled pass and the start of the next. */
  intervalMs: number;
  /**
   * One pass. It logs its own failures; the loop only catches what is left so the schedule survives.
   * `shouldStop()` turns true once `stop()` was called, so a pass can skip provider calls it has not started.
   */
  pass: (shouldStop: () => boolean) => Promise<void>;
  log: Logger;
  /** Event names, so each plugin keeps its own (`payment.worker.started`). `failed` is for a pass that threw past its own handling. */
  events: { started: string; stopped: string; failed?: string };
  /** Extra fields of the `started` log line. */
  startedFields?: Record<string, unknown>;
  /** Subject of the log messages: "SMS worker" logs "SMS worker started". */
  label: string;
};

export type WorkerLoop = {
  /** Schedules a pass every `intervalMs`. Calling it twice, or after `stop()`, does nothing. */
  start(): void;
  /** Runs one pass now, after any running pass. Does nothing once the loop is stopped. */
  tick(): Promise<void>;
  /** Stops scheduling and waits for the running pass. Safe before `start()` and when called twice. */
  stop(): Promise<void>;
};

/**
 * The scheduler of a queue worker: passes never overlap (a `tick()` queues behind a running pass),
 * the next scheduled pass is set once the last one ended, and a pass that throws does not stop the schedule.
 */
export function createWorkerLoop(options: WorkerLoopOptions): WorkerLoop {
  const { intervalMs, pass, log, events, label } = options;
  let stopped = false;
  let started = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();
  const shouldStop = () => stopped;

  const run = async (): Promise<void> => {
    const startedAt = Date.now();

    try {
      await pass(shouldStop);
    } catch (error) {
      // Last boundary: log once and keep the schedule; the next pass runs on time.
      log.error({ event: events.failed ?? "worker.pass_failed", err: error, durationMs: Date.now() - startedAt, outcome: "failure" }, `${label} pass failed`);
    }
  };

  const tick = (): Promise<void> => {
    if (stopped) return running;

    running = running.then(() => (stopped ? undefined : run()));

    return running;
  };

  const schedule = () => {
    timer = setTimeout(() => {
      void tick().then(() => {
        if (!stopped) schedule();
      });
    }, intervalMs);
  };

  return {
    tick,
    start() {
      if (started || stopped) return;

      started = true;
      schedule();
      log.info({ event: events.started, ...options.startedFields }, `${label} started`);
    },
    async stop() {
      if (stopped) return running;

      stopped = true;
      clearTimeout(timer);
      await running;
      log.info({ event: events.stopped }, `${label} stopped`);
    },
  };
}

/** The longest delay `setTimeout` can hold. It turns a longer one, `NaN` and a negative one into 1 ms. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Runs `run` with an `AbortSignal` that fires after `ms` and rejects with `onTimeout(ms)` at that
 * moment, even if `run` ignores the signal. The timer keeps the process alive until `run` settles or
 * the deadline passes (the one behind `AbortSignal.timeout` does not), and it is cleared when `run` settles.
 * An `ms` that a timer cannot hold rejects with a `RangeError` before `run` is called, so a wrong option
 * never lets a provider call out that is then reported as timed out.
 */
export function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, onTimeout: (ms: number) => Error): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_TIMER_MS) {
    return Promise.reject(new RangeError(`The deadline must be a number of milliseconds between 0 and ${MAX_TIMER_MS}, 0 excluded; got ${String(ms)}.`));
  }

  const controller = new AbortController();

  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
      // Wins over a rejection that the abort causes in `run`: that one arrives a microtask later.
      reject(onTimeout(ms));
    }, ms);

    void Promise.resolve()
      .then(() => run(controller.signal))
      .finally(() => clearTimeout(timer))
      .then(resolve, reject);
  });
}

/** Whether an error is a platform timeout or abort (`fetch` with `AbortSignal.timeout`). */
export function isAbortLike(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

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

/** A function that awaits a CMS operation and rethrows its error through `toError`. */
export function createCmsCaller(toError: (error: unknown) => unknown): <T>(operation: Promise<T>) => Promise<T> {
  return async (operation) => {
    try {
      return await operation;
    } catch (error) {
      // Translate and rethrow; the caller decides whether and how to log.
      throw toError(error);
    }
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
