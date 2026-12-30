export function createTimeoutError (): DOMException {
  return new DOMException(
    "Healthcheck timed out.", "TimeoutError"
  );
}

export function createAbortSignal (
  timeoutMs: number | undefined,
  parent?: AbortSignal
): { signal: AbortSignal, dispose: () => void } {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;

  const dispose = () => {
    clearTimeout(timeout);
    parent?.removeEventListener(
      "abort", onParentAbort
    );
  };
  const abort = (reason: unknown) => {
    dispose();
    controller.abort(reason);
  };
  const onParentAbort = () => abort(parent?.reason);

  if (parent?.aborted) {
    abort(parent.reason);

    return { signal: controller.signal, dispose, };
  }

  parent?.addEventListener(
    "abort", onParentAbort, { once: true, }
  );

  if (typeof timeoutMs === "number" && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timeout = setTimeout(
      () => abort(createTimeoutError()), timeoutMs
    );
  }

  return { signal: controller.signal, dispose, };
}

export function sleep (
  ms: number, signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(signal.reason);
  }

  return new Promise((
    resolve, reject
  ) => {
    const onAbort = () => {
      clearTimeout(timeout);
      reject(signal?.reason);
    };
    const timeout = setTimeout(
      () => {
        signal?.removeEventListener(
          "abort", onAbort
        );
        resolve();
      }, ms
    );

    signal?.addEventListener(
      "abort", onAbort, { once: true, }
    );
  });
}
