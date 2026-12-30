import type { PayloadRequest } from "payload";

import { transition } from "@nexload-sdk/payload-db";

import type { AttemptStatus, InvoiceStatus } from "../../core/status.js";
import type { StoredAttempt } from "../attempts/attempt-api.js";

import { PaymentError } from "../../core/errors.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { moveRow } from "../db/move-row.js";
import { withTransaction } from "../db/transactions.js";
import { type CardToCardOptions, loadOwnedCardAttempt } from "./submit-card-to-card.js";

/**
 * `withdrawCardToCard` (spec 7.3 step 5): the customer takes back a submission still under review.
 * In one transaction the attempt moves `awaiting-review → cancelled` and the invoice
 * `awaiting-review → open`, so another method can be started. Anything else (already reviewed,
 * or the invoice left `awaiting-review`) is `INVALID_TRANSITION` and changes nothing.
 */
export async function withdrawCardToCard(
  req: PayloadRequest,
  input: { attemptId: string; ownerId: string },
  options: Pick<CardToCardOptions, "logger">,
): Promise<{ status: AttemptStatus }> {
  const result = await withTransaction(req, async () => {
    const { attempt, invoice } = await loadOwnedCardAttempt(req, input.attemptId, input.ownerId);
    const cancelled = await transition<AttemptStatus, StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, "awaiting-review", { status: "cancelled" });

    if (!cancelled) throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: attempt.status });

    const reopened = await moveRow<InvoiceStatus>(req, INVOICES_SLUG, invoice.id, "awaiting-review", { status: "open" });

    if (!reopened) throw new PaymentError("INVALID_TRANSITION", { invoiceId: invoice.id, reason: "invoice-not-awaiting-review" });

    return { status: cancelled.status };
  });

  options.logger.info({ event: "payment.card_to_card.withdrawn", attemptId: input.attemptId }, "Card-to-card submission withdrawn by the customer");

  return result;
}
