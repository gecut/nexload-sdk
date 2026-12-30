import type { PayloadRequest } from "payload";

import { withTransaction } from "@nexload-sdk/payload-db";

import type { AttemptStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt, updateAttempt } from "../attempts/attempt-api.js";
import { FAILABLE } from "../attempts/statuses.js";
import { writeEvent } from "../events/events.js";

/**
 * `failAttempt`: `created → failed` with `failureCode` (for example a provider timeout on `request`).
 * Repeating it with the same code returns `failed`; any other state is `INVALID_TRANSITION`. That
 * includes `redirected`: another start with the same key attached its redirect, and its customer may
 * be paying. The first failure writes `onAttemptFailed` in the same transaction.
 */
export function failAttempt(req: PayloadRequest, input: { attemptId: string; code: string }): Promise<{ status: AttemptStatus }> {
  return withTransaction(req, async () => {
    const attempt = await loadAttempt(req, input.attemptId);
    const updated = await updateAttempt(req, attempt.id, FAILABLE, {
      status: "failed",
      failureCode: input.code,
      nextReconcileAt: null,
    });

    if (updated) {
      await writeEvent(req, "onAttemptFailed", attempt.invoice, { attemptId: String(attempt.id), failureCode: input.code });

      return { status: updated.status };
    }

    const current = await loadAttempt(req, input.attemptId);

    if (current.status === "failed" && current.failureCode === input.code) return { status: current.status };

    throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: current.status });
  });
}
