import { adapterErrorFields } from "@nexload-sdk/plugin-kit/api";

import type { PaymentAdapter } from "../adapter/types.js";
import type { AttemptStatus } from "../core/status.js";

import { isPaymentError } from "../core/errors.js";
import { safeReport, UnusableAnswerError, type VerifyReport } from "./report.js";
import { bump, contextFor, credentialsFor, isTimeout, type PassSummary, type ServerRuntime, withDeadline } from "./runtime.js";

type StuckAttempt = Awaited<ReturnType<ServerRuntime["cms"]["listStuckAttempts"]>>["attempts"][number];

type PassControl = {
  shouldStop: () => boolean;
  /** Aborts when `stop()` gave up waiting for the pass. */
  signal: AbortSignal;
};

/**
 * - `recorded`, `expired`, `window-missed`: the attempt has its end, stored in CMS.
 * - `unresolved`: no final answer; CMS set the time of the next question. `unasked`: the same without a question.
 * - `abandoned`: the worker stopped first, so nothing was recorded.
 */
type ReconcileOutcome = "recorded" | "expired" | "window-missed" | "unresolved" | "unasked" | "adapter-missing" | "skipped" | "abandoned";

const FINAL: readonly ReconcileOutcome[] = ["recorded", "expired", "window-missed"];

const RECONCILE_BATCH = 50;
/** Attempts of one provider that are asked about at the same time. */
const PROVIDER_LANES = 5;
/** After this many timeouts in a row, the rest of the provider's attempts are not asked about in this pass. */
const MAX_TIMEOUTS = 3;
/** How long past its verify deadline an attempt stays open before each pass that asks about it names it in an error line. */
const UNRESOLVED_ALERT_MS = 24 * 60 * 60 * 1000;
const MAX_LOGGED_IDS = 20;

/** The attempts of one method type in a pass. */
type ProviderGroup = { adapter: PaymentAdapter; timeouts: number };

const isOpen = (status: AttemptStatus) => status === "redirected" || status === "verifying";

/**
 * Asks the provider through `inquiry`, or `verify` when the adapter has none. Throws on failure, timeout or an answer
 * without a status. Only an inquiry is cut off with the pass: a `verify` can move money.
 */
async function askProvider(runtime: ServerRuntime, group: ProviderGroup, stuck: StuckAttempt, authority: string, signal: AbortSignal): Promise<VerifyReport> {
  const { adapter } = group;
  const credentials = await credentialsFor(runtime, adapter, stuck.sealedCredentials);
  const ask = (adapter.inquiry ?? adapter.verify).bind(adapter);
  let answer: unknown;

  try {
    answer = await withDeadline(
      runtime.adapterTimeoutMs,
      (callSignal) =>
        ask(
          contextFor(
            runtime,
            adapter,
            {
              credentials,
              mode: stuck.mode,
              attempt: { id: stuck.attemptId, authority, ...(stuck.providerRef ? { providerRef: stuck.providerRef } : {}) },
              amount: stuck.payable,
            },
            callSignal,
          ),
        ),
      adapter.inquiry ? signal : undefined,
    );
    group.timeouts = 0;
  } catch (error) {
    group.timeouts = isTimeout(error) ? group.timeouts + 1 : 0;
    throw error;
  }

  const report = safeReport(adapter, answer, runtime.log, { attemptId: stuck.attemptId, provider: stuck.methodType });

  if (!report) throw new UnusableAnswerError();

  return report;
}

/** Records `result` and returns the status of the attempt after it. */
async function record(runtime: ServerRuntime, stuck: StuckAttempt, result: VerifyReport, abandoned = false): Promise<AttemptStatus> {
  const { attemptId } = stuck;
  const recorded = await runtime.callCms((signal) => runtime.cms.recordVerification({ attemptId, result, ...(abandoned ? { abandoned } : {}) }, { signal }));

  return recorded.attemptStatus;
}

/**
 * No final answer. `retryable` changes no status and writes no verification row; CMS only sets the time of the next
 * question, so other attempts get their turn. With `abandoned`, CMS ends the attempt instead when nobody came back from
 * the provider and the window is over.
 */
async function leaveUnresolved(
  runtime: ServerRuntime,
  stuck: StuckAttempt,
  failureCode: string,
  { providerRef, abandoned = false }: { providerRef?: Record<string, unknown> | undefined; abandoned?: boolean } = {},
): Promise<ReconcileOutcome> {
  const status = await record(runtime, stuck, { status: "retryable", failureCode, ...(providerRef ? { providerRef } : {}) }, abandoned);

  // An attempt that had ended before keeps its status; `abandoned` stops the asking about it.
  if (isOpen(status) || (status === stuck.status && !abandoned)) return "unresolved";

  return status === "expired" && isOpen(stuck.status) ? "expired" : "recorded";
}

/**
 * An attempt whose adapter has no `inquiry`, past its window, that no callback came for: the provider has reversed the
 * payment, so it is not asked. CMS decides, because a callback can arrive at this moment, and keeps the attempt open
 * for a margin of 5 minutes.
 */
async function missWindow(runtime: ServerRuntime, stuck: StuckAttempt): Promise<ReconcileOutcome> {
  const { attemptId, methodType: provider } = stuck;
  const status = await record(runtime, stuck, { status: "failed", failureCode: "VERIFY_WINDOW_MISSED" }, true);

  if (status !== "failed") return isOpen(status) ? "unresolved" : "recorded";

  runtime.log.error(
    { event: "payment.attempt.verify_window_missed", attemptId, provider, outcome: "failure" },
    "Provider verify window passed without a verify; attempt failed, the provider has reversed the payment",
  );

  return "window-missed";
}

/**
 * Records the provider's answer. A confirmed payment is sent once more after a short CMS error, such as a reset
 * connection: the caller then gives the attempt a later time, which can be hours away. CMS books the payment only once,
 * also when the first call did arrive. Not after a refusal or a timeout, as in `releaseSlot`.
 */
async function recordAnswer(runtime: ServerRuntime, stuck: StuckAttempt, report: VerifyReport): Promise<AttemptStatus> {
  try {
    return await record(runtime, stuck, report);
  } catch (error) {
    const isConfirmed = report.status === "paid" || report.status === "already-verified";

    if (!isConfirmed || isPaymentError(error)) throw error;

    // Handled by the second call, whose failure reaches the caller.
    runtime.log.warn(
      { event: "payment.verification.record_retried", err: error, attemptId: stuck.attemptId, provider: stuck.methodType, outcome: "retry" },
      "Could not record a confirmed payment; it is sent to CMS once more",
    );

    return record(runtime, stuck, report);
  }
}

/** Records what the provider answered and says what became of the attempt. */
async function settle(runtime: ServerRuntime, adapter: PaymentAdapter, stuck: StuckAttempt, report: VerifyReport): Promise<ReconcileOutcome> {
  const { status, failureCode, providerRef } = report;

  // Only `pending` from `inquiry` says that nobody has paid. From `verify` it can mean a payment that is not settled yet.
  if (status === "pending") return leaveUnresolved(runtime, stuck, failureCode ?? "PENDING", { providerRef, abandoned: adapter.inquiry !== undefined });
  if (status === "retryable") return leaveUnresolved(runtime, stuck, failureCode ?? "PENDING", { providerRef });

  // Without inquiry this is `verify` asked without a callback: while the window is open, "not paid" may only mean
  // the customer is still on the provider's page, so it is not final. Past the window, or once the attempt ended, it is.
  if (!adapter.inquiry && isOpen(stuck.status) && !stuck.pastVerifyDeadline && (status === "failed" || status === "cancelled")) {
    return leaveUnresolved(runtime, stuck, failureCode ?? "NOT_PAID", { providerRef });
  }

  return isOpen(await recordAnswer(runtime, stuck, report)) ? "unresolved" : "recorded";
}

/**
 * Asks about one attempt that CMS listed (spec 7.6) and records the answer: a `redirected` or `verifying` one, or one
 * that ended and whose customer came back later. An inquiry leaves a `redirected` attempt where it is, so the customer
 * can still go on paying. An adapter without `inquiry` is asked through `verify`; then `beginVerify` comes first, so that
 * a payment that `verify` confirmed and CMS did not record never looks like one that nobody returned from. CMS failures
 * propagate.
 */
async function reconcileAttempt(runtime: ServerRuntime, group: ProviderGroup, stuck: StuckAttempt, { shouldStop, signal }: PassControl): Promise<ReconcileOutcome> {
  const { attemptId, authority, methodType: provider } = stuck;
  const { adapter } = group;

  if (authority === undefined) return "skipped";

  const isUnvisited = !adapter.inquiry && stuck.status === "redirected";

  if (isUnvisited && stuck.pastVerifyDeadline) return missWindow(runtime, stuck);

  if (group.timeouts >= MAX_TIMEOUTS) {
    await leaveUnresolved(runtime, stuck, "GATEWAY_TIMEOUT");

    return "unasked";
  }

  if (isUnvisited) {
    const begun = await runtime.callCms((callSignal) => runtime.cms.beginVerify({ attemptId }, { signal: callSignal }));

    // Another request ended it meanwhile.
    if (begun.state === "final") return "skipped";
    // The attempt is `verifying` now, so the next worker asks about it.
    if (shouldStop()) return "abandoned";
  }

  const startedAt = Date.now();
  let report: VerifyReport;

  try {
    report = await askProvider(runtime, group, stuck, authority, signal);
  } catch (error) {
    // Cut off by `stop()`, which logs one line for the whole pass. The next worker asks again.
    if (adapter.inquiry && signal.aborted) return "abandoned";

    // Handled: the outcome is unknown, so the attempt keeps its status until it is asked about again.
    runtime.log.warn(
      { event: "payment.provider.inquiry_failed", error: adapterErrorFields(error), attemptId, provider, durationMs: Date.now() - startedAt, outcome: "retry" },
      "Provider inquiry failed; the attempt is asked about again later",
    );

    return leaveUnresolved(runtime, stuck, isTimeout(error) ? "GATEWAY_TIMEOUT" : "GATEWAY_ERROR");
  }

  return settle(runtime, adapter, stuck, report);
}

/** An attempt whose type has no adapter here. It gets a new time like any other, so it does not starve newer attempts. */
async function reportMissingAdapter(runtime: ServerRuntime, stuck: StuckAttempt): Promise<ReconcileOutcome> {
  await record(runtime, stuck, { status: "retryable", failureCode: "METHOD_UNAVAILABLE" });
  runtime.log.error(
    { event: "payment.attempt.adapter_missing", attemptId: stuck.attemptId, provider: stuck.methodType, outcome: "failure" },
    "No adapter is registered for the stuck attempt's method type; it cannot be reconciled",
  );

  return "adapter-missing";
}

/**
 * After CMS failed on an attempt: asks it once for a new time only, so an attempt whose result can never be stored does
 * not keep its place at the head of the list. Not after a refusal, which means that the attempt is not listed again, and
 * not after a timeout, when CMS may still be storing the result. Returns whether CMS took it.
 */
async function releaseSlot(runtime: ServerRuntime, stuck: StuckAttempt, cause: unknown): Promise<boolean> {
  if (isPaymentError(cause)) return false;

  try {
    await record(runtime, stuck, { status: "retryable", failureCode: "RECORD_FAILED" });

    return true;
  } catch {
    // Handled: the caller logs the first error, and this one has the same reason or says less.
    return false;
  }
}

/** Runs `work` on each item, `lanes` at a time. `work` must not reject. */
async function inLanes<T>(items: readonly T[], lanes: number, work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();

  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (const item of queue) await work(item);
    }),
  );
}

/**
 * The items in a random order. CMS lists the oldest first; when the same few attempts hang on every pass, they must not
 * always be the first ones asked about and use up `MAX_TIMEOUTS` before the others.
 */
function shuffled<T>(items: readonly T[]): T[] {
  return items
    .map((item) => ({ item, rank: Math.random() }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item);
}

/** Whether an attempt has been open for so long that an admin must know. */
function isOverdue({ adapter }: ProviderGroup, stuck: StuckAttempt): boolean {
  return Date.now() - Date.parse(stuck.createdAt) > adapter.descriptor.timing.verifyDeadlineMs + UNRESOLVED_ALERT_MS;
}

/** One line for the attempts that stay open long after their window, however many there are. */
function logUnresolved(runtime: ServerRuntime, attempts: readonly StuckAttempt[]): void {
  if (attempts.length === 0) return;

  runtime.log.error(
    {
      event: "payment.attempt.unresolved",
      count: attempts.length,
      attemptIds: attempts.slice(0, MAX_LOGGED_IDS).map((attempt) => attempt.attemptId),
      providers: [...new Set(attempts.map((attempt) => attempt.methodType))],
      oldestAgeMs: Date.now() - Math.min(...attempts.map((attempt) => Date.parse(attempt.createdAt))),
      outcome: "failure",
    },
    "Attempts still unresolved more than 24 h past their verify deadline; they need an admin",
  );
}

/**
 * One reconcile pass over the attempts that CMS lists. The providers are asked side by side, each with a few attempts at
 * a time, so a slow one holds up only its own. A failure on one attempt does not stop the rest. Once `shouldStop` says
 * so, no further attempt is asked about; the rest stay listed for the next worker.
 */
export async function reconcilePass(runtime: ServerRuntime, control: PassControl): Promise<PassSummary> {
  const { attempts } = await runtime.callCms((callSignal) => runtime.cms.listStuckAttempts({ limit: RECONCILE_BATCH }, { signal: callSignal }));
  const counts: PassSummary["counts"] = { scanned: attempts.length };
  const unresolved: StuckAttempt[] = [];
  let stored = 0;

  const reconcile = async (group: ProviderGroup | undefined, stuck: StuckAttempt) => {
    if (control.shouldStop()) {
      bump(counts, "abandoned");

      return;
    }

    try {
      const outcome = await (group ? reconcileAttempt(runtime, group, stuck, control) : reportMissingAdapter(runtime, stuck));

      bump(counts, outcome);
      if (FINAL.includes(outcome)) stored += 1;
      if (group && (outcome === "unresolved" || outcome === "unasked") && isOverdue(group, stuck)) unresolved.push(stuck);
    } catch (error) {
      const isRescheduled = await releaseSlot(runtime, stuck, error);

      // Handled: the attempt stays open and a later pass tries it again.
      bump(counts, "errored");
      // The provider may have confirmed this payment on every pass, so it needs an admin most of all.
      if (group && isOverdue(group, stuck)) unresolved.push(stuck);
      runtime.log.warn(
        { event: "payment.reconcile.attempt_failed", err: error, attemptId: stuck.attemptId, provider: stuck.methodType, isRescheduled, outcome: "retry" },
        "Could not reconcile the attempt; a later pass tries it again",
      );
    }
  };

  await Promise.all(
    [...new Set(attempts.map((stuck) => stuck.methodType))].map((type) => {
      const adapter = runtime.adapters.get(type);
      const group = adapter && { adapter, timeouts: 0 };
      const ofType = attempts.filter((stuck) => stuck.methodType === type);

      return inLanes(shuffled(ofType), PROVIDER_LANES, (stuck) => reconcile(group, stuck));
    }),
  );
  logUnresolved(runtime, unresolved);

  return { counts, full: attempts.length >= RECONCILE_BATCH, stored };
}
