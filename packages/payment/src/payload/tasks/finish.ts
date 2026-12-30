import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { claimField } from "@nexload-sdk/payload-db";

import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { moveRow } from "../db/move-row.js";
import { writeEvent } from "../events/events.js";
import { type DeliveryStatus, loadReferencedInvoiceRow, type StoredInvoice } from "../invoices/invoice-api.js";
import { completeProviderRefund, failProviderRefund } from "../refunds/refund-api.js";
import { MISMATCH, refundIdOf, type StoredTask, type TaskStatus } from "./queue.js";

/** What a task does to its refund, its delivery and its invoice when it ends. All of it runs on the caller's transaction. */

/** `lastError` of a delivery that nobody is owed, because the provider cancelled the purchase. */
const PURCHASE_CANCELLED = "PURCHASE_CANCELLED";
/** `lastError` of the cancel of a wrong amount, when the provider has confirmed the right one since. */
const PAYMENT_CONFIRMED = "PAYMENT_CONFIRMED";

/** Delivery statuses that a cancelled purchase ends. A finished delivery stays. */
const UNDELIVERED: readonly DeliveryStatus[] = ["pending", "queued", "failed"];

const isPaidBy = (invoice: Pick<StoredInvoice, "paidAttempt">, attempt: Pick<StoredAttempt, "id">) =>
  invoice.paidAttempt !== null && invoice.paidAttempt !== undefined && String(invoice.paidAttempt) === String(attempt.id);

/** Whether the task cancels a wrong amount, on the engine's own account and not for a refund. */
const cancelsWrongAmount = (task: StoredTask): boolean =>
  task.kind === "cancel" && refundIdOf(task) === undefined && task.payload?.reason === MISMATCH;

/**
 * Why the task must not be sent to the provider any more, or undefined when it must. The delivery of a cancelled
 * purchase is owed to nobody. The cancel of a wrong amount would take back a payment that the invoice has taken since.
 */
export function withdrawalOf(task: StoredTask, attempt: Pick<StoredAttempt, "id">, invoice: Pick<StoredInvoice, "delivery" | "paidAttempt">): string | undefined {
  if (task.kind === "deliver" && invoice.delivery?.status === "not-required") return PURCHASE_CANCELLED;
  if (cancelsWrongAmount(task) && isPaidBy(invoice, attempt)) return PAYMENT_CONFIRMED;

  return undefined;
}

/**
 * One log line for a task that ended because of `reason` (`withdrawalOf`). `isSent` says that a call may have reached the
 * provider without a known outcome. For a cancel that is an error: the paid attempt may have lost its money there.
 */
export function logWithdrawn(log: Logger, task: StoredTask, reason: string, isSent: boolean): void {
  const fields = { taskId: String(task.id), kind: task.kind, attemptId: String(task.attempt), tries: task.tries, code: reason };

  if (task.kind === "cancel" && isSent) {
    log.error(
      { event: "payment.task.cancel_unconfirmed", ...fields, outcome: "failure" },
      "The cancel of a wrong amount may have reached the provider before the attempt was paid; check there whether the paid invoice still has its money",
    );
  } else {
    log.info({ event: "payment.task.withdrawn", ...fields, outcome: "success" }, "Payment task ended, because nobody needs it any more");
  }
}

/** Ends the `deliver` tasks of an attempt that no worker holds. `claimTasks` ends the ones that a worker gives back. */
async function withdrawDeliveries(req: PayloadRequest, attemptId: string | number): Promise<void> {
  const found = await req.payload.find({
    collection: TASKS_SLUG as never,
    where: { and: [{ attempt: { equals: attemptId } }, { kind: { equals: "deliver" } }, { status: { equals: "queued" } }] },
    limit: 0,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  for (const { id } of found.docs) await moveRow<TaskStatus>(req, TASKS_SLUG, id, "queued", { status: "failed", lastError: PURCHASE_CANCELLED });
}

/**
 * The task succeeded: its refund completes, or its invoice is `delivered` with `onInvoiceDelivered`. A cancel of the
 * payment that the invoice took also ends the delivery. Returns whether the engine's own cancel of a wrong amount hit
 * that payment: nothing in the engine gives the invoice back its money then.
 */
export async function onTaskSucceeded(req: PayloadRequest, task: StoredTask, result: unknown): Promise<{ isPaidAttemptCancelled: boolean }> {
  const refundId = refundIdOf(task);
  const attempt = await loadAttempt(req, String(task.attempt));
  const isPurchaseCancelled = task.kind === "cancel" && isPaidBy(await loadReferencedInvoiceRow(req, attempt.invoice), attempt);

  // Tasks before the invoice, in the order of a report about a delivery, so that the two never wait for each other.
  if (isPurchaseCancelled) await withdrawDeliveries(req, attempt.id);
  if (refundId !== undefined) await completeProviderRefund(req, refundId, result);
  if (isPurchaseCancelled) await claimField(req, INVOICES_SLUG, attempt.invoice, "delivery_status", UNDELIVERED, "not-required");

  if (task.kind === "deliver" && (await claimField(req, INVOICES_SLUG, attempt.invoice, "delivery_status", ["queued"], "delivered"))) {
    await writeEvent(req, "onInvoiceDelivered", attempt.invoice, {
      attemptId: String(attempt.id),
      deliveredAt: task.payload?.deliveredAt,
      invoiceNumber: task.payload?.invoiceNumber,
    });
  }

  return { isPaidAttemptCancelled: isPurchaseCancelled && cancelsWrongAmount(task) };
}

/**
 * The task failed for good: its refund or delivery is `failed`, and the host gets `onTaskFailed`. When nobody needs the
 * task any more there is nothing for the host to settle: no event, and the reason is returned (`withdrawalOf`).
 */
export async function onTaskFailed(req: PayloadRequest, task: StoredTask, error: string | null, result?: unknown): Promise<string | undefined> {
  const refundId = refundIdOf(task);
  const attempt = await loadAttempt(req, String(task.attempt));

  if (refundId !== undefined) await failProviderRefund(req, refundId, result);
  if (task.kind === "deliver") await claimField(req, INVOICES_SLUG, attempt.invoice, "delivery_status", ["queued"], "failed");

  // Read after the write above, which waits for a cancel that ends the delivery at the same time.
  const withdrawal = withdrawalOf(task, attempt, await loadReferencedInvoiceRow(req, attempt.invoice));

  if (withdrawal) return withdrawal;

  await writeEvent(req, "onTaskFailed", attempt.invoice, {
    taskId: String(task.id),
    kind: task.kind,
    attemptId: String(attempt.id),
    tries: task.tries,
    error,
    ...(refundId === undefined ? {} : { refundId }),
  });

  return undefined;
}
