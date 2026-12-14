import { isSmsError } from "../core/errors.js";
import { adapterErrorFields, callCms, deliver, type SmsRuntime } from "./runtime.js";

export type SmsWorkerOptions = { intervalMs?: number; leaseMs?: number };

export type SmsWorker = {
  /** Schedules a pass every `intervalMs`. Calling it twice does nothing. */
  start(): void;
  /** Runs one pass now (after any running pass). For tests and cron-style hosts. */
  tick(): Promise<void>;
  /** Stops scheduling and waits for the running pass. */
  stop(): Promise<void>;
};

const DEFAULT_INTERVAL_MS = 10_000;
const DEFAULT_LEASE_MS = 60_000;
const MAX_BATCH = 20;

/** Messages per pass: the whole batch must finish inside one lease, even if every send hits the timeout. */
export function batchSize(leaseMs: number, adapterTimeoutMs: number): number {
  return Math.max(1, Math.min(MAX_BATCH, Math.floor(leaseMs / adapterTimeoutMs) - 1));
}

type PassCounts = { claimed: number; sent: number; failed: number; retry: number };

async function pass(runtime: SmsRuntime, leaseMs: number): Promise<PassCounts> {
  const { provider, messages } = await callCms(runtime.cms.claimMessages({ limit: batchSize(leaseMs, runtime.adapterTimeoutMs), leaseMs }));
  const counts: PassCounts = { claimed: messages.length, sent: 0, failed: 0, retry: 0 };

  if (provider === null) return counts;

  for (const message of messages) {
    const outcome = await deliver(runtime, provider, message);
    const result =
      outcome.kind === "sent"
        ? { outcome: "sent" as const, ...(outcome.messageId === undefined ? {} : { providerMessageId: outcome.messageId }), ...(outcome.providerData === undefined ? {} : { providerData: outcome.providerData }) }
        : { outcome: outcome.kind, code: outcome.code };

    try {
      const { status } = await callCms(runtime.cms.reportMessage({ messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result }));

      // Count what CMS stored: a retry on the last try is stored as failed.
      counts[status === "sent" ? "sent" : status === "failed" ? "failed" : "retry"] += 1;
    } catch (error) {
      if (isSmsError(error) && error.code === "MESSAGE_NOT_FOUND") {
        // An admin deleted the row mid-send: nothing to report to.
        runtime.log.debug({ event: "sms.message.report_gone", messageId: message.messageId }, "SMS result not reported: the message was deleted");
        continue;
      }
      // The lease expires and the message is claimed again; the pass goes on with the next one.
      runtime.log.error({ event: "sms.message.report_failed", messageId: message.messageId, ...adapterErrorFields(error), outcome: "failure" }, "Could not report the SMS result to CMS");
    }
  }

  return counts;
}

/** One pass as a job: one summary on success (debug when idle), one error on failure. */
async function job(runtime: SmsRuntime, leaseMs: number): Promise<void> {
  const startedAt = Date.now();

  try {
    const counts = await pass(runtime, leaseMs);

    runtime.log[counts.claimed === 0 ? "debug" : "info"]({ event: "sms.messages.completed", ...counts, durationMs: Date.now() - startedAt, outcome: "success" }, "SMS pass completed");
  } catch (error) {
    // Outermost job boundary: log once; the next pass runs on schedule.
    runtime.log.error({ event: "sms.messages.failed", ...adapterErrorFields(error), durationMs: Date.now() - startedAt, outcome: "failure" }, "SMS pass failed");
  }
}

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) throw new TypeError(`SmsWorker: ${name} must be a positive whole number.`);
}

/**
 * The queue worker: every `intervalMs` claims due messages, sends them one by one and reports each result.
 * Run one per deployment; a second is wasteful, not harmful, because claims are leased.
 */
export function createWorker(runtime: SmsRuntime): (options?: SmsWorkerOptions) => SmsWorker {
  return (options = {}) => {
    const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;

    assertPositiveInteger("intervalMs", intervalMs);
    assertPositiveInteger("leaseMs", leaseMs);
    if (leaseMs <= runtime.adapterTimeoutMs) throw new TypeError("SmsWorker: leaseMs must be greater than the adapter timeout.");

    let stopped = false;
    let started = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running: Promise<void> = Promise.resolve();

    const tick = (): Promise<void> => {
      if (stopped) return running;

      running = running.then(() => (stopped ? undefined : job(runtime, leaseMs)));

      return running;
    };

    const schedule = () => {
      timer = setTimeout(() => {
        void tick().then(() => {
          if (!stopped) schedule();
        });
      }, intervalMs);
    };

    return {
      tick,
      start() {
        if (started || stopped) return;

        started = true;
        schedule();
        runtime.log.info({ event: "sms.worker.started", intervalMs, leaseMs }, "SMS worker started");
      },
      async stop() {
        if (stopped) return running;

        stopped = true;
        clearTimeout(timer);
        await running;
        runtime.log.info({ event: "sms.worker.stopped" }, "SMS worker stopped");
      },
    };
  };
}
