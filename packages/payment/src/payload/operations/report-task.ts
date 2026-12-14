import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { claimField, endLease, withTransaction } from "@nexload-sdk/payload-db";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt } from "../attempts/attempt-api.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { writeEvent } from "../events/events.js";
import { completeProviderRefund, failProviderRefund } from "../refunds/refund-api.js";
import { loadTask, refundIdOf, type StoredTask, type TaskStatus } from "../tasks/queue.js";

/** Tries after which a task fails for good, however the worker reports it. */
export const MAX_TASK_TRIES = 5;

const MAX_ERROR_LENGTH = 500;
/** A task that has run `tries` times waits `2^tries x 30 s` before it may be claimed again. */
const BACKOFF_BASE_MS = 30_000;

export type ReportTaskInput = {
  taskId: string;
  /** The lease the report comes from, as `claimTasks` returned it. */
  claimedAt: string;
  outcome: "succeeded" | "failed" | "retry";
  result?: unknown;
  error?: string;
};

export type ReportTaskOptions = { logger: Logger };

type Reported = { status: TaskStatus; applied: boolean; task?: StoredTask };

/** The task succeeded: its refund completes, or its invoice is `delivered` with `onInvoiceDelivered`. */
async function onSucceeded(req: PayloadRequest, task: StoredTask, result: unknown): Promise<void> {
  const refundId = refundIdOf(task);

  if (refundId !== undefined) {
    await completeProviderRefund(req, refundId, result);

    return;
  }
  if (task.kind !== "deliver") return;

  const attempt = await loadAttempt(req, String(task.attempt));

  if (await claimField(req, INVOICES_SLUG, attempt.invoice, "delivery_status", ["queued"], "delivered")) {
    await writeEvent(req, "onInvoiceDelivered", attempt.invoice, {
      attemptId: String(attempt.id),
      deliveredAt: task.payload?.deliveredAt,
      invoiceNumber: task.payload?.invoiceNumber,
    });
  }
}

/** The task failed for good: its refund or delivery is `failed`, and the host gets `onTaskFailed`. */
async function onFailed(req: PayloadRequest, task: StoredTask, error: string | null, result: unknown): Promise<void> {
  const refundId = refundIdOf(task);
  const attempt = await loadAttempt(req, String(task.attempt));

  if (refundId !== undefined) await failProviderRefund(req, refundId, result);
  if (task.kind === "deliver") await claimField(req, INVOICES_SLUG, attempt.invoice, "delivery_status", ["queued"], "failed");

  await writeEvent(req, "onTaskFailed", attempt.invoice, {
    taskId: String(task.id),
    kind: task.kind,
    attemptId: String(attempt.id),
    tries: task.tries,
    error,
    ...(refundId === undefined ? {} : { refundId }),
  });
}

function move(req: PayloadRequest, task: StoredTask, claimedAt: string, data: { status: TaskStatus } & Record<string, unknown>): Promise<StoredTask | null> {
  return endLease<TaskStatus, StoredTask>(req, TASKS_SLUG, task.id, claimedAt, data);
}

function sameInstant(a: string | null | undefined, b: string): boolean {
  return typeof a === "string" && Date.parse(a) === Date.parse(b);
}

async function apply(req: PayloadRequest, input: ReportTaskInput): Promise<Reported> {
  const task = await loadTask(req, input.taskId);

  if (!task) throw new PaymentError("INVALID_TRANSITION", { taskId: input.taskId, reason: "task-not-found" });
  // Reported after the lease ran out and the task moved on (another worker's claim, admin retry): keep what is there.
  if (task.status !== "claimed" || !sameInstant(task.claimedAt, input.claimedAt)) return { status: task.status, applied: false };

  const result = input.result === undefined ? {} : { result: input.result };
  const error = input.error === undefined ? null : input.error.slice(0, MAX_ERROR_LENGTH);
  let moved: StoredTask | null;

  if (input.outcome === "succeeded") {
    moved = await move(req, task, input.claimedAt, { status: "succeeded", lastError: null, ...result });
    if (moved) await onSucceeded(req, moved, input.result);
  } else {
    const tries = task.tries + 1;

    if (input.outcome === "retry" && tries < MAX_TASK_TRIES) {
      const runAfter = new Date(Date.now() + 2 ** tries * BACKOFF_BASE_MS).toISOString();

      moved = await move(req, task, input.claimedAt, { status: "queued", tries, claimedAt: null, runAfter, lastError: error });
    } else {
      moved = await move(req, task, input.claimedAt, { status: "failed", tries, lastError: error, ...result });
      if (moved) await onFailed(req, moved, error, input.result);
    }
  }

  if (!moved) return { status: (await loadTask(req, input.taskId))?.status ?? task.status, applied: false };

  return { status: moved.status, applied: true, task: moved };
}

/**
 * `reportTask` (spec 7.6): the worker's result for a claimed task, in one transaction.
 * - `succeeded`: task `succeeded`; a provider refund becomes `succeeded` and updates the invoice's
 *   refund fields with its event; a Delivery sets `delivery.status = delivered` and writes
 *   `onInvoiceDelivered`.
 * - `retry`: task back to `queued` with `tries + 1` and `runAfter` pushed out by `2^tries x 30 s`;
 *   `claimTasks` does not return it before then.
 * - `failed`, or a retry that reaches `MAX_TASK_TRIES`: task `failed`; its refund or delivery
 *   becomes `failed`, and `onTaskFailed` is written. An admin can retry it from the panel.
 *
 * Accepted only while the task is still `claimed` under the lease named by `claimedAt`, checked in
 * the same conditional update that moves it. Otherwise (a late report after the lease ran out and
 * another worker claimed the task, an admin retry, or a repeat) nothing changes and the current
 * status is returned. An unknown task is
 * `INVALID_TRANSITION`.
 */
export async function reportTask(req: PayloadRequest, input: ReportTaskInput, options: ReportTaskOptions): Promise<{ status: TaskStatus }> {
  const reported = await withTransaction(req, () => apply(req, input));
  const log = options.logger;
  const fields = { taskId: input.taskId, kind: reported.task?.kind, tries: reported.task?.tries };

  if (!reported.applied) {
    log.debug({ event: "payment.task.report_ignored", taskId: input.taskId, status: reported.status }, "Task report ignored: task is not claimed");
  } else if (reported.status === "succeeded") {
    log.info({ event: "payment.task.succeeded", ...fields, outcome: "success" }, "Payment task succeeded");
  } else if (reported.status === "failed") {
    log.warn({ event: "payment.task.failed", ...fields, outcome: "failure" }, "Payment task failed for good");
  } else {
    log.debug({ event: "payment.task.retry_scheduled", ...fields, outcome: "retry" }, "Payment task queued for retry");
  }

  return { status: reported.status };
}
