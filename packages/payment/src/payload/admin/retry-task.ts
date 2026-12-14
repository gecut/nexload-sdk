import type { PayloadRequest } from "payload";

import { claimField, transition, withTransaction } from "@nexload-sdk/payload-db";

import type { AdapterDescriptor } from "../../adapter/types.js";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt } from "../attempts/attempt-api.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { requeueProviderRefund } from "../refunds/refund-api.js";
import { refundIdOf, type StoredTask, type TaskStatus } from "../tasks/queue.js";

/**
 * Admin retry of a task that failed for good (spec 7.8 step 3): task `failed → queued` with
 * `tries` reset, and what it works for back to waiting: a provider refund `failed → queued`, its
 * task kind and payload rebuilt from the invoice as it stands now (refused with
 * `REFUND_EXCEEDS_PAID` if refunds recorded since leave no room), a Delivery
 * `delivery.status failed → queued`. One transaction. A task in any other status, or a deliver task
 * whose delivery is no longer `failed` (a newer task owns it), is `INVALID_TRANSITION`.
 */
export function retryTask(req: PayloadRequest, taskId: string, options: { methodTypes: readonly AdapterDescriptor[] }): Promise<{ status: TaskStatus }> {
  return withTransaction(req, async () => {
    const task = await transition<TaskStatus, StoredTask>(req, TASKS_SLUG, taskId, "failed", {
      status: "queued",
      tries: 0,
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
