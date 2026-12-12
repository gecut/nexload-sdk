import type { PayloadRequest } from "payload";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt } from "../attempts/attempt-api.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { claimField, transition, withTransaction } from "../db/transitions.js";
import { requeueProviderRefund } from "../refunds/refund-api.js";
import { refundIdOf, type StoredTask, type TaskStatus } from "../tasks/queue.js";

/**
 * Admin retry of a task that failed for good (spec 7.8 step 3): task `failed → queued` with
 * `tries` reset, and what it works for back to waiting: a provider refund `failed → queued` (refused
 * with `REFUND_EXCEEDS_PAID` if refunds recorded since leave no room), a Delivery
 * `delivery.status failed → queued`. One transaction. A task in any other status is
 * `INVALID_TRANSITION`.
 */
export function retryTask(req: PayloadRequest, taskId: string): Promise<{ status: TaskStatus }> {
  return withTransaction(req, async () => {
    const task = await transition<TaskStatus, StoredTask>(req, TASKS_SLUG, taskId, "failed", {
      status: "queued",
      tries: 0,
      claimedAt: null,
      lastError: null,
    });

    if (!task) throw new PaymentError("INVALID_TRANSITION", { taskId, reason: "task-not-failed" });

    const refundId = refundIdOf(task);

    if (refundId !== undefined) await requeueProviderRefund(req, refundId);
    if (task.kind === "deliver") {
      const attempt = await loadAttempt(req, String(task.attempt));

      await claimField(req, INVOICES_SLUG, attempt.invoice, "delivery_status", ["failed"], "queued");
    }

    return { status: task.status };
  });
}
