import type { AfterCommitCallback, AfterCommitLogger } from "./registry.js";

/** Writes one entry. A logger that throws never changes the result of a transaction. */
export function logSafe(
  log: AfterCommitLogger,
  level: keyof AfterCommitLogger,
  fields: { event: string; [field: string]: unknown },
  message: string,
): void {
  try {
    log[level](fields, message);
  } catch {
    // There is no other place to report it.
  }
}

export async function runSafe(
  log: AfterCommitLogger,
  key: string,
  fn: AfterCommitCallback,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    logSafe(
      log,
      "error",
      { event: "payload-hooks.after_commit.callback_failed", key, err },
      "After-commit callback failed",
    );
  }
}

export function scheduleImmediate(
  log: AfterCommitLogger,
  key: string,
  fn: AfterCommitCallback,
): void {
  queueMicrotask(() => {
    void runSafe(log, key, fn);
  });
}
