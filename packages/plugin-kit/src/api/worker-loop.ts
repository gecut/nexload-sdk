import type { Logger } from "@nexload-sdk/logger";

import { assertTimerMs } from "./deadline.js";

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

export type WorkerLoopOptions = {
  /** Time between the end of one pass and the start of the next scheduled one. Above 0 and at most 2147483647, else a `RangeError`. */
  intervalMs: number;
  /**
   * One pass. It logs its own failures; the loop only catches what is left so the schedule survives.
   * `shouldStop()` turns true once `stop()` was called, so a pass can skip provider calls it has not started.
   */
  pass: (shouldStop: () => boolean) => Promise<WorkerPassResult | void>;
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
  /**
   * Runs one pass now. During a running pass it waits for one more pass, which all calls made in that time share.
   * Does nothing once the loop is stopped. A pass must not await it: the shared pass starts only when that pass has ended.
   */
  tick(): Promise<void>;
  /** Stops scheduling and waits for the running pass. Safe before `start()` and when called twice. */
  stop(): Promise<void>;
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

/**
 * The scheduler of a queue worker: passes never overlap, at most one waits behind the running one, and the next
 * scheduled pass is set once the last one ended. A pass that reports `more` work is followed at once by the next;
 * a failed one always waits the interval, so an outage does not run the whole queue through failing calls.
 */
export function createWorkerLoop(options: WorkerLoopOptions): WorkerLoop {
  const { intervalMs, pass, log, events, label } = options;

  assertTimerMs("intervalMs", intervalMs);

  let stopped = false;
  let started = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The running pass. It stays set until a queued pass has taken over, so no `tick()` can start one in between. */
  let active: Promise<void> | undefined;
  let queued: Promise<void> | undefined;
  let runningSince: string | null = null;
  let lastPass: WorkerPassRecord | null = null;
  const shouldStop = () => stopped;

  const run = async (): Promise<void> => {
    // `performance.now()` only moves forward; the system clock can step back during a pass.
    const from = performance.now();
    const startedAt = new Date().toISOString();
    let outcome: WorkerPassRecord["outcome"] = "success";
    let more = false;

    runningSince = startedAt;

    try {
      const result = await pass(shouldStop);

      more = result?.more === true;
      outcome = result?.outcome === "failure" ? "failure" : "success";
    } catch (error) {
      // Last boundary: log once and keep the schedule; the next pass runs on time.
      outcome = "failure";
      guarded(() => log.error({ event: events.failed ?? "worker.pass_failed", err: error, durationMs: Math.round(performance.now() - from), outcome }, `${label} pass failed`));
    }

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
    async stop() {
      const first = !stopped;

      stopped = true;
      clearTimeout(timer);
      await (queued ?? active);
      if (first) guarded(() => log.info({ event: events.stopped }, `${label} stopped`));
    },
    status() {
      const state = stopped ? (active ? "stopping" : "stopped") : started ? "started" : "idle";

      return { state, runningSince, lastPass: lastPass && { ...lastPass } };
    },
  };
}
