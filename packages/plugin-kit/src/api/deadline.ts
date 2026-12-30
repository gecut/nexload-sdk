/** The longest delay `setTimeout` can hold. It turns a longer one, `NaN` and a negative one into 1 ms. */
export const MAX_TIMER_MS = 2 ** 31 - 1;

/** Throws a `RangeError` that starts with `name` when a timer cannot hold `ms`. */
export function assertTimerMs(name: string, ms: number): void {
  if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_TIMER_MS) {
    throw new RangeError(`${name} must be a number of milliseconds between 0 and ${MAX_TIMER_MS}, 0 excluded; got ${String(ms)}.`);
  }
}

/**
 * Runs `run` with an `AbortSignal` that fires after `ms` and rejects with `onTimeout(ms)` at that
 * moment, even if `run` ignores the signal. The timer keeps the process alive until `run` settles or
 * the deadline passes (the one behind `AbortSignal.timeout` does not), and it is cleared when `run` settles.
 * An `ms` that a timer cannot hold rejects with a `RangeError` before `run` is called, so a wrong option
 * never lets a provider call out that is then reported as timed out.
 *
 * When `options.signal` aborts first, the promise rejects with its reason, unchanged, and the signal of `run`
 * aborts with the same reason. `run` is not called if that happened before its turn. Tell this case from a
 * timeout with `options.signal.aborted`. The listener is removed when the promise settles.
 */
export function withDeadline<T>(ms: number, run: (signal: AbortSignal) => Promise<T>, onTimeout: (ms: number) => Error, options?: { signal?: AbortSignal }): Promise<T> {
  const outer = options?.signal;

  return new Promise<T>((resolve, reject) => {
    // A throw in here rejects the promise.
    assertTimerMs("The deadline", ms);
    outer?.throwIfAborted();

    const controller = new AbortController();
    const release = () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onOuterAbort);
    };
    const onOuterAbort = () => {
      release();
      controller.abort(outer?.reason);
      reject(outer?.reason);
    };
    const timer = setTimeout(() => {
      release();
      controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
      // Wins over a rejection that the abort causes in `run`: that one arrives a microtask later.
      reject(onTimeout(ms));
    }, ms);

    outer?.addEventListener("abort", onOuterAbort, { once: true });

    void Promise.resolve()
      .then(() => {
        controller.signal.throwIfAborted();

        return run(controller.signal);
      })
      .finally(release)
      .then(resolve, reject);
  });
}

/** Whether an error is a platform timeout or abort (`fetch` with `AbortSignal.timeout`). */
export function isAbortLike(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}
