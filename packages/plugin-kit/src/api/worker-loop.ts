import type { Logger } from "@nexload-sdk/logger";

import { assertTimerMs, MAX_TIMER_MS } from "./deadline.js";

/** What a pass tells the loop. A pass that returns nothing succeeded and has no more work. */
export type WorkerPassResult = {
  /** More work is waiting and this pass made progress: the next pass follows at once. */
  more?: boolean;
  /** `failure` when the pass handled its own error. Default `success`. */
  outcome?: "success" | "failure";
};

export type WorkerPassRecord = { startedAt: string; durationMs: number; outcome: "success" | "failure"; more: boolean };

export type WorkerStatus = {
  /** `idle` until `start()`, also for a host that only calls `tick()`. */
  state: "idle" | "started" | "stopping" | "stopped";
  /** ISO start of the running pass; an old one means the pass hangs. */
  runningSince: string | null;
  lastPass: WorkerPassRecord | null;
};

export type WorkerStopOptions = {
  /** Longest wait for the running pass, in milliseconds. 0 does not wait. Without it, or with `Infinity`, the wait has no limit. */
  timeoutMs?: number;
  /** Ends the wait when it aborts. */
  signal?: AbortSignal;
};

export type WorkerLoopOptions = {
  /** Time between the end of one pass and the start of the next scheduled one. Above 0 and at most 2147483647, else a `RangeError`. */
  intervalMs: number;
  /**
   * One pass. It logs its own failures; the loop only catches what is left so the schedule survives.
   * `shouldStop()` turns true once `stop()` was called, so a pass can skip provider calls it has not started.
   * `signal` aborts with an `AbortError` only when a `stop()` gave up waiting for this pass. Pass it to calls that
   * are safe to cut off, such as reads.
   */
  pass: (shouldStop: () => boolean, signal: AbortSignal) => Promise<WorkerPassResult | void>;
  /** Logs one warning when a pass runs longer than this, for example the lease of its rows. Same range as `intervalMs`. */
  slowAfterMs?: number;
  log: Logger;
  /**
   * Event names, so each plugin keeps its own (`payment.worker.started`). `failed` is for a pass that threw past its own
   * handling, `slow` for one that ran longer than `slowAfterMs`, `stopTimedOut` for a `stop()` that gave up waiting.
   */
  events: { started: string; stopped: string; failed?: string; slow?: string; stopTimedOut?: string };
  /** Extra fields of the `started` log line. */
  startedFields?: Record<string, unknown>;
  /** Subject of the log messages: "SMS worker" logs "SMS worker started". */
  label: string;
};

export type WorkerLoop = {
  /** Schedules a pass every `intervalMs`. Calling it twice, or after `stop()`, does nothing. */
  start(): void;
  /**
   * Runs one pass now. During a running pass it waits for one more pass, which all calls made in that time share.
   * Does nothing once the loop is stopped. A pass must not await it: the shared pass starts only when that pass has ended.
   */
  tick(): Promise<void>;
  /**
   * Stops scheduling at once and waits for the running pass, until `timeoutMs` or `signal` ends the wait. Then the
   * signal of the pass aborts, one warning is logged and `stop()` resolves; the pass itself may still be running.
   * Safe before `start()` and when called again: each call has its own limit. Several loops stop inside one grace time
   * with `Promise.all` over their `stop()` calls. A pass that awaits it for its own loop must give a limit.
   * A `timeoutMs` that is `NaN` or negative rejects with a `RangeError`, after the schedule was stopped.
   */
  stop(options?: WorkerStopOptions): Promise<void>;
  /** A copy of the current state, for a health check. It holds no error text. */
  status(): WorkerStatus;
};

/** Runs a log call of the loop. A logger that throws must not end the schedule or make `tick()` or `stop()` reject. */
function guarded(write: () => void): void {
  try {
    write();
  } catch {
    // Nothing is logged here: the logger is what failed, so there is no place left to report it.
  }
}

/** Resolves when `work` ends, `ms` passed or `signal` aborted, whatever comes first. `work` never rejects. */
function waitAtMost(work: Promise<void>, ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (ms === 0 || signal?.aborted) return Promise.resolve();

  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    // A longer limit than a timer can hold (24 days) is no limit.
    const timer = ms > MAX_TIMER_MS ? undefined : setTimeout(finish, ms);

    signal?.addEventListener("abort", finish, { once: true });
    void work.then(finish);
  });
}

/**
 * The scheduler of a queue worker: passes never overlap, at most one waits behind the running one, and the next
 * scheduled pass is set once the last one ended. A pass that reports `more` work is followed at once by the next;
 * a failed one always waits the interval, so an outage does not run the whole queue through failing calls.
 */
export function createWorkerLoop(options: WorkerLoopOptions): WorkerLoop {
  const { intervalMs, slowAfterMs, pass, log, events, label } = options;

  assertTimerMs("intervalMs", intervalMs);
  if (slowAfterMs !== undefined) assertTimerMs("slowAfterMs", slowAfterMs);

  let stopped = false;
  let started = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The running pass. It stays set until a queued pass has taken over, so no `tick()` can start one in between. */
  let active: Promise<void> | undefined;
  let queued: Promise<void> | undefined;
  let runningSince: string | null = null;
  let lastPass: WorkerPassRecord | null = null;
  /** Warns about the running pass. */
  let slowTimer: ReturnType<typeof setTimeout> | undefined;
  /** The closing line was logged: `stopped`, or the warning of a `stop()` that gave up. */
  let closed = false;
  /** Aborts when a `stop()` gave up. One is enough: no pass starts after that. */
  const abandon = new AbortController();
  const shouldStop = () => stopped;

  const run = async (): Promise<void> => {
    // `performance.now()` only moves forward; the system clock can step back during a pass.
    const from = performance.now();
    const startedAt = new Date().toISOString();
    let outcome: WorkerPassRecord["outcome"] = "success";
    let more = false;

    runningSince = startedAt;
    if (slowAfterMs !== undefined) {
      slowTimer = setTimeout(() => {
        guarded(() => log.warn({ event: events.slow ?? "worker.pass_slow", limitMs: slowAfterMs, outcome: "failure" }, `${label} pass is slow`));
      }, slowAfterMs);
    }

    try {
      const result = await pass(shouldStop, abandon.signal);

      more = result?.more === true;
      outcome = result?.outcome === "failure" ? "failure" : "success";
    } catch (error) {
      // Last boundary: log once and keep the schedule; the next pass runs on time.
      outcome = "failure";
      guarded(() => log.error({ event: events.failed ?? "worker.pass_failed", err: error, durationMs: Math.round(performance.now() - from), outcome }, `${label} pass failed`));
    }

    clearTimeout(slowTimer);
    runningSince = null;
    lastPass = { startedAt, durationMs: Math.round(performance.now() - from), outcome, more };
  };

  const begin = (): Promise<void> => {
    // The interval counts from the end of this pass.
    clearTimeout(timer);

    active = Promise.resolve()
      .then(() => (stopped ? undefined : run()))
      .then(() => {
        if (queued) return;

        active = undefined;
        if (started && !stopped) schedule(lastPass?.more && lastPass.outcome === "success" ? 0 : intervalMs);
      });

    return active;
  };

  const tick = (): Promise<void> => {
    if (stopped) return queued ?? active ?? Promise.resolve();
    if (!active) return begin();

    queued ??= active.then(() => {
      queued = undefined;
      active = undefined;

      return stopped ? undefined : begin();
    });

    return queued;
  };

  const schedule = (delayMs: number) => {
    timer = setTimeout(() => void tick(), delayMs);
  };

  return {
    tick,
    start() {
      if (started || stopped) return;

      started = true;
      // A pass that a `tick()` started sets the timer when it ends.
      if (!active) schedule(intervalMs);
      guarded(() => log.info({ event: events.started, ...options.startedFields }, `${label} started`));
    },
    async stop({ timeoutMs = Number.POSITIVE_INFINITY, signal } = {}) {
      const from = performance.now();

      stopped = true;
      clearTimeout(timer);

      // Written this way round, so that `NaN` is refused too.
      if (typeof timeoutMs !== "number" || !(timeoutMs >= 0)) throw new RangeError(`timeoutMs must be 0 or more milliseconds; got ${String(timeoutMs)}.`);

      const ending = queued ?? active;

      if (ending) await waitAtMost(ending, timeoutMs, signal);
      if (closed) return;

      closed = true;
      if (runningSince === null) {
        guarded(() => log.info({ event: events.stopped }, `${label} stopped`));

        return;
      }

      // The pass may never end, so it keeps no timer of this loop.
      clearTimeout(slowTimer);
      guarded(() => log.warn({ event: events.stopTimedOut ?? "worker.stop_timed_out", waitedMs: Math.round(performance.now() - from), outcome: "failure" }, `${label} stopped waiting for its running pass`));
      abandon.abort(new DOMException("The worker stopped waiting for this pass.", "AbortError"));
    },
    status() {
      const state = stopped ? (runningSince === null ? "stopped" : "stopping") : started ? "started" : "idle";

      return { state, runningSince, lastPass: lastPass && { ...lastPass } };
    },
  };
}
