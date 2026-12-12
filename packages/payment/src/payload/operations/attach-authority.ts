import type { PayloadRequest } from "payload";

import type { Redirect } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { transition, withTransaction } from "../db/transitions.js";

export type AttachAuthorityInput = {
  attemptId: string;
  authority: string;
  redirect: Redirect;
  providerRef?: Record<string, unknown>;
};

const alreadyAttached = (attempt: StoredAttempt, authority: string) => attempt.status === "redirected" && attempt.authority === authority;

/**
 * `attachAuthority` (spec 7.2 step 4): `created → redirected`, storing the provider's authority,
 * redirect and `providerRef`. Repeating it with the same authority returns `redirected` and changes
 * nothing; any other state, or another authority, is `INVALID_TRANSITION`.
 */
export function attachAuthority(req: PayloadRequest, input: AttachAuthorityInput): Promise<{ status: AttemptStatus }> {
  return withTransaction(req, async () => {
    const attempt = await loadAttempt(req, input.attemptId);

    if (alreadyAttached(attempt, input.authority)) return { status: attempt.status };
    // Card-to-card has no provider and never gets an authority.
    if (attempt.methodSnapshot.type === CARD_TO_CARD_TYPE) {
      throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: attempt.status });
    }

    const updated = await transition<AttemptStatus, StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, "created", {
      status: "redirected",
      authority: input.authority,
      redirect: input.redirect,
      ...(input.providerRef === undefined ? {} : { providerRef: input.providerRef }),
    });

    if (updated) return { status: updated.status };

    // Another request moved it first; a concurrent attach of the same authority is still a success.
    const current = await loadAttempt(req, input.attemptId);

    if (alreadyAttached(current, input.authority)) return { status: current.status };

    throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: current.status });
  });
}
