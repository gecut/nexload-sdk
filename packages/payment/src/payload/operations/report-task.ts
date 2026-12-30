import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { withTransaction } from "@nexload-sdk/payload-db";
import { sameInstant } from "@nexload-sdk/plugin-kit/cms";

import { PaymentError } from "../../core/errors.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { endRowLease } from "../db/move-row.js";
import { logWithdrawn, onTaskFailed, onTaskSucceeded } from "../tasks/finish.js";
import { isAccepted, loadTask, MAX_TASK_DELAY_MS, PENDING, type StoredTask, type TaskStatus } from "../tasks/queue.js";

/** Tries after which a task that the provider never accepted fails for good, however the worker reports it. */
export const MAX_TASK_TRIES = 5;

const MAX_ERROR_LENGTH = 500;
/** After failure or poll number `n` a task waits `2^n x 30 s` before it may be claimed again, and never longer than the limit. */
const BACKOFF_BASE_MS = 30_000;
/** Age at which a task that the provider accepted and never finished becomes an error line. */
const PENDING_ALERT_MS = 3 * 24 * 60 * 60_000;

const runAfter = (n: number) => new Date(Date.now() + Math.min(2 ** n * BACKOFF_BASE_MS, MAX_TASK_DELAY_MS)).toISOString();

export type ReportTaskInput = {
  taskId: string;
  /** The lease the report comes from, as `claimTasks` returned it. */
  claimedAt: string;
  outcome: "succeeded" | "failed" | "retry";
  result?: unknown;
  error?: string;
};

export type ReportTaskOptions = { logger: Logger };

type Reported = {
  status: TaskStatus;
  applied: boolean;
  task?: StoredTask;
  isPaidAttemptCancelled?: boolean;
  /** Set when the task failed and nobody needed it any more. */
  withdrawal?: { reason: string; isSent: boolean };
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The result to store: what the provider said now, over what it said when it accepted the task. An answer that leaves
 * out the reference of the accepted work must not lose it.
 */
function mergeResult(task: StoredTask, result: unknown): unknown {
  const previous = isAccepted(task) ? (task.result ?? undefined) : undefined;

  return isRecord(previous) && isRecord(result) ? { ...previous, ...result } : (result ?? previous);
}

async function apply(req: PayloadRequest, input: ReportTaskInput): Promise<Reported> {
  const task = await loadTask(req, input.taskId);

  if (!task) throw new PaymentError("INVALID_TRANSITION", { taskId: input.taskId, reason: "task-not-found" });
  // Reported after the lease ran out and the task moved on (another worker's claim, admin retry): keep what is there.
  if (task.status !== "claimed" || !sameInstant(task.claimedAt, input.claimedAt)) return { status: task.status, applied: false };

  // The worker is alive, so the claims without a report start again.
  const move = (data: { status: TaskStatus } & Record<string, unknown>) =>
    endRowLease<TaskStatus, StoredTask>(req, TASKS_SLUG, task.id, input.claimedAt, { claims: 0, ...data });
  const error = input.error === undefined ? null : input.error.slice(0, MAX_ERROR_LENGTH);
  const result = mergeResult(task, input.result);
  const final = result === undefined ? {} : { result };
  const tries = task.tries + 1;
  let moved: StoredTask | null;
  let isPaidAttemptCancelled = false;
  let withdrawal: Reported["withdrawal"];

  if (input.outcome === "succeeded") {
    moved = await move({ status: "succeeded", lastError: null, ...final });
    if (moved) ({ isPaidAttemptCancelled } = await onTaskSucceeded(req, moved, result));
  } else if (input.outcome === "retry" && error === PENDING) {
    const polls = (task.polls ?? 0) + 1;

    // Null instead of the result of an earlier round, which an admin has ended since.
    moved = await move({ status: "queued", polls, claimedAt: null, runAfter: runAfter(polls), lastError: error, result: result ?? null });
  } else if (input.outcome === "retry" && (isAccepted(task) || tries < MAX_TASK_TRIES)) {
    // `lastError` changes here, so a row from before `polls` gets its first one.
    const accepted = isAccepted(task) ? { polls: Math.max(task.polls ?? 0, 1) } : {};

    moved = await move({ status: "queued", tries, claimedAt: null, runAfter: runAfter(tries), lastError: error, ...accepted });
  } else {
    moved = await move({ status: "failed", tries, lastError: error, ...final });
    if (moved) {
      const reason = await onTaskFailed(req, moved, error, result);
      // The provider did nothing when it refuses the first call, or the work that it had accepted.
      const isSent = input.outcome === "retry" || (!isAccepted(task) && (task.tries > 0 || (task.claims ?? 0) > 1));

      if (reason) withdrawal = { reason, isSent };
    }
  }

  if (!moved) return { status: (await loadTask(req, input.taskId))?.status ?? task.status, applied: false };

  return { status: moved.status, applied: true, task: moved, isPaidAttemptCancelled, withdrawal };
}

/** One log line for a report that counted. */
function logReport(log: Logger, { task, isPaidAttemptCancelled, withdrawal }: Reported & { task: StoredTask }): void {
  const fields = { taskId: String(task.id), kind: task.kind, tries: task.tries, polls: task.polls ?? 0 };

  if (task.status === "succeeded" && isPaidAttemptCancelled) {
    log.error(
      { event: "payment.task.paid_attempt_cancelled", ...fields, attemptId: String(task.attempt), outcome: "success" },
      "The provider cancelled a wrong amount after the attempt was paid; check there whether the paid invoice still has its money",
    );
  } else if (task.status === "succeeded") {
    log.info({ event: "payment.task.succeeded", ...fields, outcome: "success" }, "Payment task succeeded");
  } else if (withdrawal) {
    logWithdrawn(log, task, withdrawal.reason, withdrawal.isSent);
  } else if (task.status === "failed") {
    log.warn({ event: "payment.task.failed", ...fields, outcome: "failure" }, "Payment task failed for good");
  } else if (isAccepted(task) && Date.now() - Date.parse(task.createdAt) > PENDING_ALERT_MS) {
    log.error({ event: "payment.task.pending_long", ...fields, outcome: "retry" }, "The provider accepted this task days ago and has not finished it");
  } else {
    log.debug({ event: "payment.task.retry_scheduled", ...fields, outcome: "retry" }, "Payment task queued for retry");
  }
}

/**
 * `reportTask` (spec 7.6): the worker's result for a claimed task, in one transaction.
 * - `succeeded`: task `succeeded`; a provider refund becomes `succeeded` and updates the invoice's
 *   refund fields with its event; a Delivery sets `delivery.status = delivered` and writes
 *   `onInvoiceDelivered`. A cancel of the payment that the invoice took ends its delivery too.
 * - `retry` with the error `PENDING`: the provider accepted the task and is not done. Task back to `queued` with
 *   `polls + 1` and the answer stored for the next call, for as long as the provider needs. `runAfter` moves out by
 *   `2^polls x 30 s`, at most 6 hours; `claimTasks` does not return the task before then.
 * - any other `retry`: the same with `tries + 1`. A task that the provider accepted never fails by this, because the
 *   outcome is unknown and a refund that failed frees its amount for another one.
 * - `failed`, or a retry that reaches `MAX_TASK_TRIES` before the provider accepted the task: task `failed`; its refund
 *   or delivery becomes `failed`, and `onTaskFailed` is written, unless nobody needs the task any more. An admin can
 *   retry it from the panel.
 *
 * Accepted only while the task is still `claimed` under the lease named by `claimedAt`, checked in
 * the same conditional update that moves it. Otherwise (a late report after the lease ran out and
 * another worker claimed the task, an admin retry, or a repeat) nothing changes and the current
 * status is returned. An unknown task is
 * `INVALID_TRANSITION`.
 */
export async function reportTask(req: PayloadRequest, input: ReportTaskInput, options: ReportTaskOptions): Promise<{ status: TaskStatus }> {
  const reported = await withTransaction(req, () => apply(req, input));

  if (reported.applied && reported.task) {
    logReport(options.logger, { ...reported, task: reported.task });
  } else {
    options.logger.debug({ event: "payment.task.report_ignored", taskId: input.taskId, status: reported.status }, "Task report ignored: task is not claimed");
  }

  return { status: reported.status };
}
