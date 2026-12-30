import type { AfterCommitCallback, AfterCommitLogger } from "./registry.js";

export async function runSafe(
  log: AfterCommitLogger,
  key: string,
  fn: AfterCommitCallback,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    try {
      log.error(
        { event: "payload-hooks.after_commit.callback_failed", key, err },
        "After-commit callback failed",
      );
    } catch {
      // Never let a failing logger reject the commit.
    }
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
