import { isCMSOperationError } from "@nexload-sdk/payload-operations/errors";
import { createWorkerLoop } from "@nexload-sdk/plugin-kit/api";

import { isSmsError } from "../core/errors.js";
import { clipCode, deliver, immediateResult, type SmsRuntime } from "./runtime.js";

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
/** Time one message may need after its send for the report to CMS, counted into the batch budget. */
const REPORT_ALLOWANCE_MS = 1_000;

/** Messages per pass: the whole batch must finish inside one lease, even if every send hits the timeout and every report takes its allowance. */
function batchSize(leaseMs: number, adapterTimeoutMs: number): number {
  return Math.max(1, Math.min(MAX_BATCH, Math.floor(leaseMs / (adapterTimeoutMs + REPORT_ALLOWANCE_MS)) - 1));
}

type PassCounts = { claimed: number; sent: number; failed: number; retry: number; skipped: number };

type ReportInput = Parameters<SmsRuntime["cms"]["reportMessage"]>[0];

/**
 * Answers of the operations client that the provider data can cause: it does not fit the schema or JSON, it is too large, or
 * CMS failed to store it (a database refuses some text), which the client sees as an internal error.
 */
const DATA_REFUSALS: ReadonlySet<string> = new Set(["INPUT_VALIDATION_FAILED", "BAD_REQUEST", "PAYLOAD_TOO_LARGE", "INTERNAL_SERVER_ERROR"]);

/**
 * Reports a result to CMS. The provider has accepted a `sent` message, so when CMS refuses the report and the provider data can
 * be the reason (`DATA_REFUSALS`), it is reported once more without it: a lost report would get the message sent again when its
 * lease runs out. Any other failure goes to the caller, because the data does not change it: the message is gone, CMS gave no
 * answer (a timeout here or in the client, a lost connection), or it refuses every call.
 */
async function report(runtime: SmsRuntime, input: ReportInput): Promise<{ status: string }> {
  try {
    return await runtime.callCms((signal) => runtime.cms.reportMessage(input, { signal }));
  } catch (error) {
    if (input.result.outcome !== "sent" || input.result.providerData === undefined || !isCMSOperationError(error) || !DATA_REFUSALS.has(error.code)) throw error;

    runtime.log.warn({ event: "sms.message.report_retried", messageId: input.messageId, err: error, outcome: "retry" }, "CMS refused the SMS report; reporting again without the provider data");

    const { providerData: _dropped, ...result } = input.result;

    return runtime.callCms((signal) => runtime.cms.reportMessage({ ...input, result }, { signal }));
  }
}

async function pass(runtime: SmsRuntime, leaseMs: number, shouldStop: () => boolean): Promise<PassCounts> {
  const { provider, messages } = await runtime.callCms((signal) => runtime.cms.claimMessages({ limit: batchSize(leaseMs, runtime.adapterTimeoutMs), leaseMs }, { signal }));
  const counts: PassCounts = { claimed: messages.length, sent: 0, failed: 0, retry: 0, skipped: 0 };

  if (provider === null) return counts;

  for (const [index, message] of messages.entries()) {
    // Shutdown: no new provider call. The unstarted messages stay claimed and are claimed again once their lease runs out.
    if (shouldStop()) {
      counts.skipped = messages.length - index;
      break;
    }

    const outcome = await deliver(runtime, provider, message);
    const result =
      outcome.kind === "sent"
        ? immediateResult(outcome)
        : { outcome: outcome.kind, code: clipCode(outcome.code) };

    try {
      const { status } = await report(runtime, { messageId: message.messageId, claimedAt: message.claimedAt, providerId: provider.providerId, providerType: provider.providerType, result } as ReportInput);

      // Count what CMS stored: a retry on the last try is stored as failed.
      counts[status === "sent" ? "sent" : status === "failed" ? "failed" : "retry"] += 1;
    } catch (error) {
      if (isSmsError(error) && error.code === "MESSAGE_NOT_FOUND") {
        // An admin deleted the row mid-send: nothing to report to.
        runtime.log.debug({ event: "sms.message.report_gone", messageId: message.messageId }, "SMS result not reported: the message was deleted");
        continue;
      }
      // The lease expires and the message is claimed again; the pass goes on with the next one.
      runtime.log.error({ event: "sms.message.report_failed", messageId: message.messageId, err: error, outcome: "failure" }, "Could not report the SMS result to CMS");
    }
  }

  return counts;
}

/** One pass as a job: one summary on success (debug when idle), one error on failure. */
async function job(runtime: SmsRuntime, leaseMs: number, shouldStop: () => boolean): Promise<void> {
  const startedAt = Date.now();

  try {
    const counts = await pass(runtime, leaseMs, shouldStop);

    runtime.log[counts.claimed === 0 ? "debug" : "info"]({ event: "sms.messages.completed", ...counts, durationMs: Date.now() - startedAt, outcome: "success" }, "SMS pass completed");
  } catch (error) {
    // Outermost job boundary: log once; the next pass runs on schedule.
    runtime.log.error({ event: "sms.messages.failed", err: error, durationMs: Date.now() - startedAt, outcome: "failure" }, "SMS pass failed");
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

    return createWorkerLoop({
      intervalMs,
      pass: (shouldStop) => job(runtime, leaseMs, shouldStop),
      log: runtime.log,
      events: { started: "sms.worker.started", stopped: "sms.worker.stopped", failed: "sms.messages.failed" },
      startedFields: { intervalMs, leaseMs },
      label: "SMS worker",
    });
  };
}
