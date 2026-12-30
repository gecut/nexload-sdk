import { createWorkerLoop, withDeadline } from "@nexload-sdk/plugin-kit/api";

import { isSmsError } from "../core/errors.js";
import { createPendingReports, MAX_FAILED_REPORTS, type PendingReports, type ReportInput } from "./pending-reports.js";
import { clipCode, deliver, type DeliveryProvider, immediateResult, MAX_TIMER_MS, type SmsRuntime } from "./runtime.js";

export type SmsWorkerOptions = {
  /** Time between the end of one pass and the start of the next, in milliseconds. Default 10 s. A full batch is followed at once. */
  intervalMs?: number;
  /** How long CMS holds a claimed message for this worker, in milliseconds. Default 60 s. More than `adapterTimeoutMs`. */
  leaseMs?: number;
  /**
   * Wraps every pass, scheduled or from `tick()`, for a host that keeps a request context of its own. Await `pass()` once.
   * `getLogContext().traceId` is already the trace id of the pass.
   */
  runPass?: (pass: () => Promise<void>) => Promise<void>;
};

export type SmsWorkerStopOptions = {
  /** Longest wait in milliseconds, for the running pass and the last reports together. 0 does not wait. Default: no limit. */
  timeoutMs?: number;
  /** Ends the wait when it aborts. */
  signal?: AbortSignal;
};

export type SmsWorkerStatus = {
  /** `idle` until `start()`, also for a host that only calls `tick()`. `stopping` while a pass still runs after `stop()`. */
  state: "idle" | "started" | "stopping" | "stopped";
  /** ISO start of the running pass; an old one means that the pass hangs. */
  runningSince: string | null;
  /**
   * `failure`: CMS did not take a result, or the pass threw. `more`: the pass succeeded with a full batch, and the next one
   * follows at once.
   */
  lastPass: { startedAt: string; durationMs: number; outcome: "success" | "failure"; more: boolean } | null;
};

export type SmsWorker = {
  /** Schedules a pass every `intervalMs`. Calling it twice, or after `stop()`, does nothing. */
  start(): void;
  /**
   * Runs one pass now. During a running pass it waits for one more pass, which all calls made in that time share. Does nothing
   * after `stop()`. For tests and cron-style hosts. Such a host calls `tick()` on one worker each time, not on a new one, and
   * calls `stop()` before the process ends: the results that CMS did not take live in the worker.
   */
  tick(): Promise<void>;
  /**
   * Stops scheduling and waits for the running pass, which ends after the send in flight and gives its unsent messages back.
   * Then it reports once more the results that CMS did not take, until three of these reports failed. A result that is still
   * open is logged with its message id: that message may be sent again, unless it is sensitive.
   */
  stop(options?: SmsWorkerStopOptions): Promise<void>;
  /** A copy of the current state, for a health check. */
  status(): SmsWorkerStatus;
};

const DEFAULT_INTERVAL_MS = 10_000;
const DEFAULT_LEASE_MS = 60_000;
const MAX_BATCH = 20;
/** Time one message may need after its send for the report to CMS, counted into the batch budget. */
const REPORT_ALLOWANCE_MS = 1_000;

/** Messages per pass that fit one lease when every send hits the timeout and every report takes its allowance. The pass checks the lease again before each send. */
function batchSize(leaseMs: number, adapterTimeoutMs: number): number {
  return Math.max(1, Math.min(MAX_BATCH, Math.floor(leaseMs / (adapterTimeoutMs + REPORT_ALLOWANCE_MS)) - 1));
}

type Outcome = "success" | "failure";
type PassCounts = { claimed: number; sent: number; failed: number; retry: number; skipped: number };
type PassResult = { counts: PassCounts; more: boolean; outcome: Outcome };
type ClaimedMessage = Awaited<ReturnType<SmsRuntime["cms"]["claimMessages"]>>["messages"][number];

function reportFor(provider: DeliveryProvider, message: ClaimedMessage, result: ReportInput["result"]): ReportInput {
  return { messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result };
}

/** Sends one message, unless it has expired since the claim. */
async function send(runtime: SmsRuntime, provider: DeliveryProvider, message: ClaimedMessage, elapsedMs: number): Promise<ReportInput["result"]> {
  if (message.expiresInMs !== undefined && elapsedMs >= message.expiresInMs) return { outcome: "failed", code: "EXPIRED" };

  const outcome = await deliver(runtime, provider, message);

  return outcome.kind === "retry" ? { outcome: "retry", code: clipCode(outcome.code) } : immediateResult(outcome);
}

/**
 * Gives messages back that no provider got, so they are due again at once. One after another: on SQLite with transactions, two
 * writes at the same moment can fail as busy. It ends after `MAX_FAILED_REPORTS` failures, or once it took a whole lease. A
 * message that CMS did not take back waits for its lease.
 */
async function release(runtime: SmsRuntime, provider: DeliveryProvider, messages: readonly ClaimedMessage[], leaseMs: number): Promise<void> {
  const from = performance.now();
  const open = new Set(messages.map(({ messageId }) => messageId));
  let failures = 0;
  let err: unknown;

  for (const message of messages) {
    if (failures === MAX_FAILED_REPORTS || performance.now() - from >= leaseMs) break;

    try {
      await runtime.callCms((signal) => runtime.cms.reportMessage(reportFor(provider, message, { outcome: "released" }), { signal }));
      open.delete(message.messageId);
    } catch (error) {
      if (isSmsError(error) && error.code === "MESSAGE_NOT_FOUND") {
        // A deleted message needs no release.
        open.delete(message.messageId);
      } else {
        // Logged once below.
        failures += 1;
        err ??= error;
      }
    }
  }

  if (open.size > 0) {
    runtime.log.warn({ event: "sms.messages.release_failed", failed: open.size, messageIds: [...open], ...(failures > 0 ? { err } : {}), outcome: "failure" }, "CMS did not take unsent SMS messages back; they wait for their lease");
  }
}

async function pass(runtime: SmsRuntime, pending: PendingReports, leaseMs: number, shouldStop: () => boolean): Promise<PassResult> {
  const counts: PassCounts = { claimed: 0, sent: 0, failed: 0, retry: 0, skipped: 0 };

  if (!(await pending.flush())) return { counts, more: false, outcome: "failure" };
  if (shouldStop()) return { counts, more: false, outcome: "success" };

  const limit = batchSize(leaseMs, runtime.adapterTimeoutMs);
  // Taken before the claim, so the lease and `expiresInMs` end here a little early, never late.
  const claimedFrom = performance.now();
  const { provider, messages } = await runtime.callCms((signal) => runtime.cms.claimMessages({ limit, leaseMs }, { signal }));
  let outcome: Outcome = "success";

  counts.claimed = messages.length;
  if (provider === null) return { counts, more: false, outcome };

  const unsent: ClaimedMessage[] = [];

  for (const message of messages) {
    const kept = pending.get(message.messageId);
    // A kept retry belongs to the try before. Reported under this claim, it would spend a second try without a provider call.
    const known = kept?.result.outcome === "retry" ? undefined : kept;
    const elapsedMs = performance.now() - claimedFrom;

    // A known final result needs no provider call. It is reported in any case: a release would get its message sent again.
    if (!known && (unsent.length > 0 || shouldStop() || elapsedMs + runtime.adapterTimeoutMs >= leaseMs)) {
      unsent.push(message);
      continue;
    }

    const input = known ? { ...known, claimedAt: message.claimedAt } : reportFor(provider, message, await send(runtime, provider, message, elapsedMs));

    try {
      const answer = await pending.send(input);

      // Count what CMS stored: a retry on the last try is stored as failed.
      if (answer !== "gone") counts[answer.status === "sent" ? "sent" : answer.status === "failed" ? "failed" : "retry"] += 1;
    } catch (error) {
      // Handled: `pending` keeps the result, and the pass goes on with the next message.
      outcome = "failure";
      runtime.log.error({ event: "sms.message.report_failed", messageId: message.messageId, err: error, outcome: "failure" }, "Could not report the SMS result to CMS; the worker keeps it and reports it again");
    }
  }

  counts.skipped = unsent.length;
  await release(runtime, provider, unsent, leaseMs);

  // Only final results count as progress. Without any, or after a failed report, the next pass waits the interval.
  return { counts, more: outcome === "success" && messages.length === limit && counts.sent + counts.failed > 0, outcome };
}

/** One pass as a job: one summary on success (debug when idle, a warning when the lease was too short), one error on failure. */
async function job(runtime: SmsRuntime, pending: PendingReports, leaseMs: number, shouldStop: () => boolean): Promise<{ more: boolean; outcome: Outcome }> {
  const startedAt = Date.now();

  try {
    const { counts, more, outcome } = await pass(runtime, pending, leaseMs, shouldStop);
    const level = counts.claimed === 0 ? "debug" : counts.skipped > 0 && !shouldStop() ? "warn" : "info";

    runtime.log[level]({ event: "sms.messages.completed", ...counts, durationMs: Date.now() - startedAt, outcome }, "SMS pass completed");

    return { more, outcome };
  } catch (error) {
    // Outermost job boundary: log once; the next pass runs on schedule.
    runtime.log.error({ event: "sms.messages.failed", err: error, durationMs: Date.now() - startedAt, outcome: "failure" }, "SMS pass failed");

    return { more: false, outcome: "failure" };
  }
}

/** Resolves when `work` ends, `ms` passed or `signal` aborted, whatever comes first. `work` never rejects. */
async function waitAtMost(work: Promise<unknown>, ms: number, signal: AbortSignal | undefined): Promise<void> {
  try {
    // A longer limit than a timer can hold (24 days) counts as that.
    await withDeadline(Math.min(ms, MAX_TIMER_MS), () => work, () => new DOMException("The wait is over.", "TimeoutError"), signal ? { signal } : {});
  } catch {
    // Only the wait ended. The caller logs what is still open.
  }
}

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) throw new TypeError(`SmsWorker: ${name} must be a positive whole number.`);
  if (value > MAX_TIMER_MS) throw new RangeError(`SmsWorker: ${name} must be at most ${MAX_TIMER_MS}.`);
}

/**
 * The queue worker: every pass reports the results that CMS did not take before, claims due messages, sends them one by one
 * and reports each result. A message is sent only while its lease lasts long enough for the whole send.
 * Run one per deployment; a second is wasteful, not harmful, because claims are leased.
 */
export function createWorker(runtime: SmsRuntime): (options?: SmsWorkerOptions) => SmsWorker {
  return (options = {}) => {
    const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;

    assertPositiveInteger("intervalMs", intervalMs);
    assertPositiveInteger("leaseMs", leaseMs);
    if (leaseMs <= runtime.adapterTimeoutMs) throw new TypeError("SmsWorker: leaseMs must be greater than the adapter timeout.");

    const pending = createPendingReports(runtime);
    const loop = createWorkerLoop({
      intervalMs,
      slowAfterMs: leaseMs,
      ...(options.runPass ? { runPass: options.runPass } : {}),
      pass: (shouldStop) => job(runtime, pending, leaseMs, shouldStop),
      log: runtime.log,
      events: {
        started: "sms.worker.started",
        stopped: "sms.worker.stopped",
        failed: "sms.worker.pass_failed",
        slow: "sms.worker.pass_slow",
        stopTimedOut: "sms.worker.stop_timed_out",
      },
      startedFields: { intervalMs, leaseMs },
      label: "SMS worker",
    });
    /** The reports of `stop()`. All its calls share one round. */
    let lastFlush: Promise<boolean> | undefined;
    let lossLogged = false;

    return {
      start: loop.start,
      tick: loop.tick,
      status: loop.status,
      async stop({ timeoutMs = Number.POSITIVE_INFINITY, signal } = {}) {
        const from = performance.now();

        await loop.stop({ timeoutMs, ...(signal ? { signal } : {}) });

        const leftMs = timeoutMs - (performance.now() - from);

        // A pass that still runs reports for itself.
        if (pending.ids().length > 0 && loop.status().state === "stopped" && leftMs > 0) {
          lastFlush ??= pending.flush({ last: true });
          await waitAtMost(lastFlush, leftMs, signal);
        }

        const messageIds = pending.ids();

        if (messageIds.length === 0 || lossLogged) return;

        lossLogged = true;
        runtime.log.error({ event: "sms.worker.reports_lost", pending: messageIds.length, messageIds, outcome: "failure" }, "SMS worker stopped before CMS took these results; their messages may be sent again");
      },
    };
  };
}
