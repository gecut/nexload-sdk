import type { PayloadRequest } from "payload";

import { transition, withTransaction } from "@nexload-sdk/payload-db";

import type { Redirect } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";

import { isPaymentError, PaymentError } from "../../core/errors.js";
import { isAttemptExpired, loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { assertPaymentPathOpen, type PaymentPathOptions } from "../attempts/payment-path.js";
import { ATTEMPTS_SLUG, authorityKeyOf } from "../collections/attempts.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { changeRow } from "../db/move-row.js";
import { loadInvoice } from "../invoices/invoice-api.js";

export type AttachAuthorityInput = {
  attemptId: string;
  authority: string;
  redirect: Redirect;
  providerRef?: Record<string, unknown>;
};

/**
 * A redirect lets the customer pay, so it is refused once the invoice can no longer take a payment
 * or the attempt's TTL ran out (startAttempt checked this earlier, but the invoice may have moved
 * since). The contract only declares `INVALID_TRANSITION` here; the precise code goes in `details`.
 */
async function assertCanRedirect(req: PayloadRequest, attempt: StoredAttempt, options: PaymentPathOptions): Promise<void> {
  const attemptId = String(attempt.id);

  if (isAttemptExpired(attempt)) throw new PaymentError("INVALID_TRANSITION", { attemptId, reason: "expired" });

  try {
    await assertPaymentPathOpen(req, await loadInvoice(req, String(attempt.invoice)), options);
  } catch (error) {
    // Translate refusals to the one code this operation declares; anything else propagates.
    if (!isPaymentError(error)) throw error;
    throw new PaymentError("INVALID_TRANSITION", { attemptId, reason: error.code }, { cause: error });
  }
}

const alreadyAttached = (attempt: StoredAttempt, authority: string) => attempt.status === "redirected" && attempt.authority === authority;

/**
 * `attachAuthority` (spec 7.2 step 4): `created → redirected`, storing the provider's authority,
 * redirect and `providerRef`. Repeating it with the same authority returns `redirected` and changes
 * nothing; any other state, or another authority, is `INVALID_TRANSITION`.
 *
 * Without adapter transactions all of it is one update (`changeRow`), so a write that fails never leaves a `redirected`
 * attempt without an authority, which nobody could pay, ask about or start again.
 */
export function attachAuthority(req: PayloadRequest, input: AttachAuthorityInput, options: PaymentPathOptions): Promise<{ status: AttemptStatus }> {
  return withTransaction(req, async () => {
    const attempt = await loadAttempt(req, input.attemptId);

    if (alreadyAttached(attempt, input.authority)) return { status: attempt.status };
    // Card-to-card has no provider and never gets an authority.
    if (attempt.methodSnapshot.type === CARD_TO_CARD_TYPE) {
      throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: attempt.status });
    }
    await assertCanRedirect(req, attempt, options);

    const data = {
      status: "redirected",
      authority: input.authority,
      // The hook of the collection derives it too, but does not run for a single update.
      authorityKey: authorityKeyOf(attempt.methodSnapshot.type, input.authority),
      redirect: input.redirect,
      redirectedAt: new Date().toISOString(),
      ...(input.providerRef === undefined ? {} : { providerRef: input.providerRef }),
    } as const;
    const updated = await changeRow<StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, [{ status: { equals: "created" } }], data, () =>
      transition<AttemptStatus, StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, "created", data),
    );

    if (updated) return { status: updated.status };

    // Another request moved it first; a concurrent attach of the same authority is still a success.
    const current = await loadAttempt(req, input.attemptId);

    if (alreadyAttached(current, input.authority)) return { status: current.status };

    throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: current.status });
  });
}
