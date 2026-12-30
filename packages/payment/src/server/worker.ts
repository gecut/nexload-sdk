import { createWorkerLoop } from "@nexload-sdk/plugin-kit/api";

import { reconcilePass } from "./reconcile.js";
import { type PassSummary, type ServerRuntime } from "./runtime.js";
import { taskCallMs, taskPass } from "./tasks.js";

export type WorkerOptions = {
  /**
   * Time between passes, at most 2147483647 ms. Default: the smallest `reconcileAfterMs` among registered adapters,
   * floored at 30 s. A pass that got a full batch and stored a final result is followed at once.
   */
  intervalMs?: number;
  /**
   * How long a claimed task stays this worker's before another worker may take it. It must be longer than
   * `adapterTimeoutMs` and `cmsTimeoutMs` together, with room for the claim, or no task could be reported in time.
   * Default: twice their sum, and at least 120 s. A pass that runs longer than this logs `payment.worker.slow`.
   */
  leaseMs?: number;
  /**
   * Wraps every pass, for a host that keeps a request context of its own. Await `pass()` once: it rejects when the pass
   * failed, which the worker logs itself.
   */
  runPass?: (pass: () => Promise<void>) => Promise<void>;
};

export type PaymentWorkerStopOptions = {
  /** Longest wait for the running pass, in milliseconds. 0 does not wait. Without it the wait has no limit. */
  timeoutMs?: number;
  /** Ends the wait when it aborts. */
  signal?: AbortSignal;
};

export type PaymentWorkerStatus = {
  /** `idle` until `start()`, also for a host that only calls `tick()`. */
  state: "idle" | "started" | "stopping" | "stopped";
  /** ISO start of the running pass; an old one means that the pass hangs. */
  runningSince: string | null;
  /**
   * `failure` when CMS could not be reached for the attempts or the tasks. `more` says that more work is waiting; only
   * after a `success` of a started worker does the next pass follow at once.
   */
  lastPass: { startedAt: string; durationMs: number; outcome: "success" | "failure"; more: boolean } | null;
};

export type PaymentWorker = {
  /** Schedules a pass every `intervalMs`. Calling it twice, or after `stop()`, does nothing. */
  start(): void;
  /**
   * Stops scheduling passes, starts no further provider call and resolves once the running pass has finished. When
   * `timeoutMs` or `signal` ends the wait first, inquiries in flight are cut off and nothing is recorded for them. A
   * `verify` or a task in flight is never cut off: it runs on to its deadline and is still reported when the process
   * lives that long.
   */
  stop(options?: PaymentWorkerStopOptions): Promise<void>;
  /**
   * Runs one pass now. During a running pass it waits for one more pass, which all calls made in that time share. Does
   * nothing once the worker is stopped.
   */
  tick(): Promise<void>;
  /** The current state, for a health check. */
  status(): PaymentWorkerStatus;
};

const MIN_INTERVAL_MS = 30_000;
const MIN_DEFAULT_LEASE_MS = 120_000;
/** The longest delay that a timer holds. */
const MAX_TIMER_MS = 2 ** 31 - 1;

function defaultIntervalMs(runtime: ServerRuntime): number {
  const thresholds = [...runtime.adapters.values()].map((adapter) => adapter.descriptor.timing.reconcileAfterMs);

  return Math.min(MAX_TIMER_MS, Math.max(MIN_INTERVAL_MS, thresholds.length > 0 ? Math.min(...thresholds) : MIN_INTERVAL_MS));
}

function leaseOf(runtime: ServerRuntime, leaseMs: number | undefined): number {
  const callMs = taskCallMs(runtime);
  const lease = leaseMs ?? Math.max(MIN_DEFAULT_LEASE_MS, Math.ceil(2 * callMs));

  if (!Number.isSafeInteger(lease) || lease <= callMs) {
    throw new RangeError(`leaseMs must be a whole number of milliseconds above adapterTimeoutMs + cmsTimeoutMs (${callMs}); got ${String(lease)}.`);
  }

  return lease;
}

/** Runs one pass of `run` as a job: one summary on success (debug when idle), one error and no result on failure. */
async function job(runtime: ServerRuntime, name: "reconcile" | "tasks", run: () => Promise<PassSummary>): Promise<PassSummary | undefined> {
  const startedAt = Date.now();

  try {
    const summary = await run();
    const { counts } = summary;
    const idle = (counts.scanned ?? counts.claimed ?? 0) === 0;

    runtime.log[idle ? "debug" : "info"](
      { event: `payment.${name}.completed`, ...counts, durationMs: Date.now() - startedAt, outcome: "success" },
      name === "reconcile" ? "Reconcile pass completed" : "Task pass completed",
    );

    return summary;
  } catch (error) {
    // Outermost job boundary: log once; the next pass runs on schedule.
    runtime.log.error(
      { event: `payment.${name}.failed`, err: error, durationMs: Date.now() - startedAt, outcome: "failure" },
      name === "reconcile" ? "Reconcile pass failed" : "Task pass failed",
    );

    return undefined;
  }
}

/**
 * The payment worker (spec 7.6): once started, every `intervalMs` it asks about stuck attempts and runs queued provider
 * tasks, side by side, one pass at a time. Nothing runs until `start()`. Run one worker per deployment; a
 * second is wasteful, not harmful, because claims are leased.
 */
export function createWorker(runtime: ServerRuntime): (options?: WorkerOptions) => PaymentWorker {
  return (options = {}) => {
    const intervalMs = options.intervalMs ?? defaultIntervalMs(runtime);
    const leaseMs = leaseOf(runtime, options.leaseMs);

    return createWorkerLoop({
      intervalMs,
      slowAfterMs: Math.min(leaseMs, MAX_TIMER_MS),
      ...(options.runPass ? { runPass: options.runPass } : {}),
      pass: async (shouldStop, signal) => {
        const runTasks = () => job(runtime, "tasks", () => taskPass(runtime, leaseMs, shouldStop));
        const jobs = await Promise.all([job(runtime, "reconcile", () => reconcilePass(runtime, { shouldStop, signal })), runTasks()]);

        // A payment that was just recorded can have queued a task, such as the cancel of a wrong amount.
        if ((jobs[0]?.stored ?? 0) > 0 && !shouldStop()) jobs.push(await runTasks());

        return {
          more: jobs.some((summary) => summary !== undefined && summary.full && summary.stored > 0),
          outcome: jobs.includes(undefined) ? "failure" : "success",
        };
      },
      log: runtime.log,
      events: {
        started: "payment.worker.started",
        stopped: "payment.worker.stopped",
        failed: "payment.worker.failed",
        slow: "payment.worker.slow",
        stopTimedOut: "payment.worker.stop_timed_out",
      },
      startedFields: { intervalMs, leaseMs },
      label: "Payment worker",
    });
  };
}
