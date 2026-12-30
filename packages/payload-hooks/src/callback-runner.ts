import type {
  AfterCommitCallback,
  AfterCommitKey,
  AfterCommitLogger,
} from "./registry.js";

/** With this many callbacks in the background, a commit waits for the next one, so load slows the writer down. */
const MAX_BACKGROUND = 100;

export type RegisteredCallback = {
  fn: AfterCommitCallback;
  background: boolean;
};

/** Runs the callbacks of one Payload instance. Each of its promises resolves, whatever the callback does. */
export interface CallbackRunner {
  /** Keeps `work` in the set of running work until it settles. */
  track(work: Promise<void>): Promise<void>;
  /** Runs a callback of a commit. Resolves when the commit can go on, which a background callback does not hold up. */
  run(key: AfterCommitKey, callback: RegisteredCallback): Promise<void>;
  /** Starts a callback in the next microtask. */
  schedule(key: AfterCommitKey, fn: AfterCommitCallback): void;
  /** True when no work is running, false when some still is after `timeoutMs`. */
  settled(timeoutMs: number): Promise<boolean>;
}

/** The text of a key for a log entry, where a symbol would be left out. */
export function keyText(key: AfterCommitKey): string {
  return typeof key === "symbol" ? (key.description ?? String(key)) : key;
}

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

async function runSafe(
  log: AfterCommitLogger,
  key: AfterCommitKey,
  fn: AfterCommitCallback,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    logSafe(
      log,
      "error",
      {
        event: "payload-hooks.after_commit.callback_failed",
        key: keyText(key),
        err,
      },
      "After-commit callback failed",
    );
  }
}

export function createCallbackRunner(log: AfterCommitLogger): CallbackRunner {
  // Holds the background callbacks, at most `MAX_BACKGROUND`, and the work of saves that are otherwise complete: one
  // promise for each commit whose callbacks run and one for each callback that had no transaction to wait for.
  const running = new Set<Promise<void>>();
  // One entry for each caller that waits, until its deadline at the latest.
  const waiting = new Set<(isSettled: boolean) => void>();
  let background = 0;

  const track = (work: Promise<void>): Promise<void> => {
    const tracked = work.finally(() => {
      running.delete(tracked);

      if (running.size === 0) {
        for (const finish of waiting) {
          finish(true);
        }
      }
    });
    running.add(tracked);

    return tracked;
  };

  return {
    track,
    async run(key, callback) {
      if (!callback.background || background >= MAX_BACKGROUND) {
        return runSafe(log, key, callback.fn);
      }

      background += 1;
      void track(
        runSafe(log, key, callback.fn).finally(() => {
          background -= 1;
        }),
      );
    },
    schedule(key, fn) {
      void track(Promise.resolve().then(() => runSafe(log, key, fn)));
    },
    settled(timeoutMs) {
      if (running.size === 0) {
        return Promise.resolve(true);
      }

      return new Promise((resolve) => {
        const finish = (isSettled: boolean): void => {
          clearTimeout(timer);
          waiting.delete(finish);
          resolve(isSettled);
        };
        const timer = setTimeout(finish, timeoutMs, false);
        waiting.add(finish);
      });
    },
  };
}
