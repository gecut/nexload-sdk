/** One timer and one abort listener, both with an end. */
export interface Deadline {
  /** Ends the timer and the listener. The signal then never aborts by itself. */
  dispose: () => void
  /** Aborts at the deadline, or with the reason of the parent. */
  readonly signal: AbortSignal
  timedOut: () => boolean
  /** Lets the process exit before the deadline. */
  unref: () => void
}

/**
 * Built by hand, because the static `timeout` and `any` of `AbortSignal` have no early end, and on
 * Node 22 a long-lived parent keeps something of each signal that `any` made from it.
 */
export function startDeadline (
  timeout: number,
  parent?: AbortSignal | null
): Deadline {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;

  const dispose = (): void => {
    clearTimeout(timer);
    parent?.removeEventListener(
      "abort", forwardAbort
    );
  };

  function forwardAbort (): void {
    dispose();
    controller.abort(parent?.reason);
  }

  if (parent?.aborted) {
    forwardAbort();
  } else {
    parent?.addEventListener(
      "abort", forwardAbort
    );
    timer = setTimeout(
      () => {
        expired = true;
        dispose();
        controller.abort(new DOMException(
          "The operation timed out.", "TimeoutError"
        ));
      }, timeout
    );
  }

  return {
    dispose,
    signal: controller.signal,
    timedOut: () => expired,
    unref: () => {
      // A browser timer is a number.
      if (typeof timer === "object") {
        timer.unref();
      }
    },
  };
}
