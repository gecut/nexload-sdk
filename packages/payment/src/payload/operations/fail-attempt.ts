import type { PayloadRequest } from "payload";

import type { AttemptStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { transition, withTransaction } from "../db/transitions.js";

/** Attempts API can still fail before verification starts; later failures go through `recordVerification`. */
const FAILABLE: readonly AttemptStatus[] = ["created", "redirected"];

/**
 * `failAttempt`: `created | redirected → failed` with `failureCode` (for example a provider
 * timeout on `request`). Repeating it with the same code returns `failed`; any other state is
 * `INVALID_TRANSITION`.
 */
export function failAttempt(req: PayloadRequest, input: { attemptId: string; code: string }): Promise<{ status: AttemptStatus }> {
  return withTransaction(req, async () => {
    const attempt = await loadAttempt(req, input.attemptId);
    const updated = await transition<AttemptStatus, StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, FAILABLE, {
      status: "failed",
      failureCode: input.code,
    });

    if (updated) return { status: updated.status };

    const current = await loadAttempt(req, input.attemptId);

    if (current.status === "failed" && current.failureCode === input.code) return { status: current.status };

    throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: current.status });
  });
}
