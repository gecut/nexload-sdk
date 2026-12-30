import type { PayloadRequest } from "payload";

import { claimField, withTransaction } from "@nexload-sdk/payload-db";

import type { AdapterDescriptor } from "../../adapter/types.js";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt } from "../attempts/attempt-api.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { moveRow } from "../db/move-row.js";
import { loadReferencedInvoiceRow } from "../invoices/invoice-api.js";
import { requeueProviderRefund } from "../refunds/refund-api.js";
import { withdrawalOf } from "../tasks/finish.js";
import { loadTask, refundIdOf, type StoredTask, type TaskStatus } from "../tasks/queue.js";

/** Throws when nobody wants the work of the task any more (`withdrawalOf`). */
async function assertStillWanted(req: PayloadRequest, taskId: string): Promise<void> {
  const task = await loadTask(req, taskId);

  if (!task) return;

  const attempt = await loadAttempt(req, String(task.attempt));
  const reason = withdrawalOf(task, attempt, await loadReferencedInvoiceRow(req, attempt.invoice));

  if (reason) throw new PaymentError("INVALID_TRANSITION", { taskId, reason });
}

/**
 * Admin retry of a task that failed for good (spec 7.8 step 3): task `failed → queued` with
 * `tries`, `polls` and `claims` reset, so the provider gets a new request, and what it works for
 * back to waiting: a provider refund `failed → queued`, its task kind and payload rebuilt from the invoice as it stands now (refused with
 * `REFUND_EXCEEDS_PAID` if refunds recorded since leave no room, `REFUND_IN_PROGRESS` while another provider refund is queued), a Delivery
 * `delivery.status failed → queued`. One transaction. A task in any other status, or a deliver task
 * whose delivery is no longer `failed` (a newer task owns it, or the purchase was cancelled), is
 * `INVALID_TRANSITION`. So is the cancel of a wrong amount once the right amount paid the attempt.
 */
export function retryTask(req: PayloadRequest, taskId: string, options: { methodTypes: readonly AdapterDescriptor[] }): Promise<{ status: TaskStatus }> {
  return withTransaction(req, async () => {
    // Before the first write, because without adapter transactions a refusal takes nothing back.
    await assertStillWanted(req, taskId);

    const task = await moveRow<TaskStatus, StoredTask>(req, TASKS_SLUG, taskId, "failed", {
      status: "queued",
      tries: 0,
      polls: 0,
      claims: 0,
      claimedAt: null,
      runAfter: new Date().toISOString(),
      lastError: null,
    });

    if (!task) throw new PaymentError("INVALID_TRANSITION", { taskId, reason: "task-not-failed" });

    const refundId = refundIdOf(task);

    if (refundId !== undefined) {
      // Rebuilt from the invoice as it stands now: refunds recorded since the failure change what the provider must be told.
      const plan = await requeueProviderRefund(req, refundId, options.methodTypes);

      await req.payload.update({ collection: TASKS_SLUG as never, id: task.id, data: plan as never, req, overrideAccess: true, depth: 0 });
    }
    if (task.kind === "deliver") {
      const attempt = await loadAttempt(req, String(task.attempt));

      // Lost when the delivery moved on: a newer deliver task owns it, so this one must not run too.
      if (!(await claimField(req, INVOICES_SLUG, attempt.invoice, "delivery_status", ["failed"], "queued"))) {
        throw new PaymentError("INVALID_TRANSITION", { taskId, reason: "delivery-not-failed" });
      }
    }

    return { status: task.status };
  });
}
