import type { PayloadRequest } from "payload";

import { holdRow, transition } from "@nexload-sdk/payload-db";

import type { AttemptStatus, InvoiceStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { moveRow } from "../db/move-row.js";
import { withTransaction } from "../db/transactions.js";
import { writeEvent } from "../events/events.js";
import { readMoney } from "../invoices/invoice-api.js";
import { markPaid, type SettleOptions, type SettleResult } from "../settle/settle.js";

export type ReviewOptions = SettleOptions & {
  /** Auth collection `reviewedBy` points to. A reviewer from another collection is not recorded. */
  reviewerCollection: string;
};

/** `reviewedBy` and `reviewedAt` for the signed-in admin. */
function reviewFields(req: PayloadRequest, reviewerCollection: string): Record<string, unknown> {
  const reviewer = req.user && req.user.collection === reviewerCollection ? { reviewedBy: req.user.id } : {};

  return { ...reviewer, reviewedAt: new Date().toISOString() };
}

/** Loads a card-to-card attempt waiting for review; anything else is `INVALID_TRANSITION`. */
async function loadReviewable(req: PayloadRequest, attemptId: string): Promise<StoredAttempt> {
  const attempt = await loadAttempt(req, attemptId);

  if (attempt.methodSnapshot.type !== CARD_TO_CARD_TYPE || attempt.status !== "awaiting-review") {
    throw new PaymentError("INVALID_TRANSITION", { attemptId, status: attempt.status, type: attempt.methodSnapshot.type });
  }

  return attempt;
}

/**
 * Approves a card-to-card submission (spec 7.3 step 3): the same settlement as a provider success,
 * through `markPaid`, with the verification `{ provider: 'card-to-card', authority: trackingCode,
 * verifiedAmount: payableAmount }` and `successKey = "card-to-card:<attemptId>"`.
 *
 * Refused with `INVALID_TRANSITION` unless the invoice is still `awaiting-review` for this attempt
 * (spec 7.3 step 5), so an invoice another path already paid is never confirmed twice. The attempt
 * row is held first (still `awaiting-review`), then the check is a conditional write on the invoice
 * row in the same transaction as `markPaid`: it holds the row, so a
 * concurrent gateway settlement waits and then finds the invoice paid (a late success), never the
 * other way round.
 *
 * `markPaid` joins this transaction, so its `payment.invoice.paid` log is written just before the
 * commit; a failed commit after it is reported by the endpoint as an error.
 */
export async function approveCardToCard(req: PayloadRequest, attemptId: string, options: ReviewOptions): Promise<SettleResult> {
  return withTransaction(req, async () => {
    const attempt = await loadReviewable(req, attemptId);

    // Attempt row first, then invoice: the same lock order as reject, withdraw and settlement, so
    // two of them on one attempt wait for each other instead of deadlocking.
    if (!(await holdRow(req, ATTEMPTS_SLUG, attempt.id, ["awaiting-review"]))) {
      throw new PaymentError("INVALID_TRANSITION", { attemptId, reason: "attempt-not-awaiting-review" });
    }

    if (!(await holdRow(req, INVOICES_SLUG, attempt.invoice, ["awaiting-review"]))) {
      throw new PaymentError("INVALID_TRANSITION", { attemptId, reason: "invoice-not-awaiting-review" });
    }

    const result = await markPaid(
      req,
      attempt,
      {
        provider: CARD_TO_CARD_TYPE,
        authority: attempt.trackingCode ?? "",
        verifiedAmount: readMoney(attempt.payableAmount),
        successKey: `${CARD_TO_CARD_TYPE}:${String(attempt.id)}`,
      },
      options,
    );

    await req.payload.update({
      collection: ATTEMPTS_SLUG as never,
      id: attempt.id,
      data: reviewFields(req, options.reviewerCollection) as never,
      req,
      overrideAccess: true,
      depth: 0,
    });

    return result;
  });
}

/**
 * Rejects a card-to-card submission (spec 7.3 step 3): attempt `awaiting-review → rejected` with the
 * reason, invoice back to `open`, and `onCardToCardRejected`, in one transaction. When another path
 * already paid the invoice it stays paid; the rejection still stands.
 */
export async function rejectCardToCard(
  req: PayloadRequest,
  attemptId: string,
  reason: string,
  options: Pick<ReviewOptions, "reviewerCollection">,
): Promise<{ status: AttemptStatus }> {
  return withTransaction(req, async () => {
    const attempt = await loadReviewable(req, attemptId);
    const rejected = await transition<AttemptStatus, StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, "awaiting-review", {
      status: "rejected",
      rejectReason: reason,
      ...reviewFields(req, options.reviewerCollection),
    });

    if (!rejected) throw new PaymentError("INVALID_TRANSITION", { attemptId });

    await moveRow<InvoiceStatus>(req, INVOICES_SLUG, attempt.invoice, "awaiting-review", { status: "open" });
    await writeEvent(req, "onCardToCardRejected", attempt.invoice, { attemptId: String(attempt.id), reason });

    return { status: rejected.status };
  });
}
