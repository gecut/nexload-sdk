import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";

import { transition } from "@nexload-sdk/payload-db";

import type { AttemptStatus, InvoiceStatus } from "../../core/status.js";

import { isPaymentError, PaymentError } from "../../core/errors.js";
import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { claimReceipt } from "../card-to-card/receipt-access.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { storedIdOf } from "../db/ids.js";
import { moveRow } from "../db/move-row.js";
import { withTransaction } from "../db/transactions.js";
import { writeEvent } from "../events/events.js";
import { type Invoice, loadInvoice, loadOwnedInvoice, readMoney } from "../invoices/invoice-api.js";

/** What the card-to-card customer operations need from the resolved plugin options. */
export type CardToCardOptions = {
  receiptUploadCollection: string | undefined;
  logger: Logger;
};

export type SubmitCardToCardInput = {
  attemptId: string;
  ownerId: string;
  trackingCode: string;
  payerCardLast4: string;
  paidAt: string;
  receiptId?: string;
};

/**
 * Loads a card-to-card attempt for its invoice's owner. Missing attempts, missing invoices and other
 * owners all raise `NOT_OWNER`; a gateway attempt is `INVALID_TRANSITION`.
 */
export async function loadOwnedCardAttempt(req: PayloadRequest, attemptId: string, ownerId: string): Promise<{ attempt: StoredAttempt; invoice: Invoice }> {
  const attempt = await loadAttempt(req, attemptId).catch((error: unknown) => {
    // Same answer as another owner's attempt, so ids cannot be probed.
    throw isPaymentError(error) && error.code === "ATTEMPT_NOT_FOUND" ? new PaymentError("NOT_OWNER", { attemptId }) : error;
  });
  const invoice = await loadOwnedInvoice(req, String(attempt.invoice), ownerId);

  if (attempt.methodSnapshot.type !== CARD_TO_CARD_TYPE) {
    throw new PaymentError("INVALID_TRANSITION", { attemptId, reason: "not-card-to-card" });
  }

  return { attempt, invoice };
}

/**
 * `submitCardToCard` (spec 7.3 step 2): the customer's claim that they paid. In one transaction the
 * invoice is claimed `open → awaiting-review` (zero rows: another submission holds it, so
 * `REVIEW_PENDING`, or it left `open`, so `INVALID_TRANSITION`), then the attempt
 * `created → awaiting-review` with the claim, and `onCardToCardSubmitted` is written. An invoice that was
 * paid or closed meanwhile takes no claim, and a `warn` is all that tells of the transfer. Invoice expiry
 * is not checked: the customer may already have moved the money, and the reviewer decides. A repeat
 * with the same tracking code returns `awaiting-review`.
 */
export async function submitCardToCard(req: PayloadRequest, input: SubmitCardToCardInput, options: CardToCardOptions): Promise<{ status: AttemptStatus }> {
  const result = await withTransaction(req, async () => {
    const { attempt, invoice } = await loadOwnedCardAttempt(req, input.attemptId, input.ownerId);

    if (attempt.status === "awaiting-review" && attempt.trackingCode === input.trackingCode) return { status: attempt.status, replayed: true };
    if (attempt.status !== "created") throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, status: attempt.status });
    if (input.receiptId !== undefined && options.receiptUploadCollection === undefined) {
      throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId, reason: "receipts-not-configured" });
    }

    const receiptId =
      input.receiptId === undefined || options.receiptUploadCollection === undefined
        ? undefined
        : storedIdOf(req, options.receiptUploadCollection, input.receiptId);
    const held = await moveRow<InvoiceStatus>(req, INVOICES_SLUG, invoice.id, "open", { status: "awaiting-review" });

    if (!held) {
      const current = await loadInvoice(req, invoice.id);

      // Paid or closed another way while the customer sent the money. Nothing stores the claim, so an admin finds it here.
      if (current.status !== "awaiting-review" && current.status !== "open") {
        options.logger.warn(
          { event: "payment.card_to_card.submitted_late", attemptId: input.attemptId, invoiceId: invoice.id, invoiceStatus: current.status },
          "Card-to-card transfer reported for an invoice that can no longer take it; check the account and give the money back",
        );
      }

      throw new PaymentError(current.status === "awaiting-review" ? "REVIEW_PENDING" : "INVALID_TRANSITION", { invoiceId: invoice.id, status: current.status });
    }

    // The receipt must exist, be unlinked and not belong to another owner; it is claimed for this one.
    if (receiptId !== undefined && options.receiptUploadCollection !== undefined) {
      await claimReceipt(req, options.receiptUploadCollection, receiptId, invoice.owner, String(attempt.id));
    }

    const moved = await transition<AttemptStatus, StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, "created", {
      status: "awaiting-review",
      trackingCode: input.trackingCode,
      payerCardLast4: input.payerCardLast4,
      paidAtClaimed: input.paidAt,
      submittedAt: new Date().toISOString(),
      ...(receiptId === undefined ? {} : { receipt: receiptId }),
    });

    // Moved since it was read (expired, cancelled): the invoice claim above rolls back with this throw.
    if (!moved) throw new PaymentError("INVALID_TRANSITION", { attemptId: input.attemptId });

    await writeEvent(req, "onCardToCardSubmitted", attempt.invoice, {
      attemptId: String(attempt.id),
      amount: readMoney(attempt.payableAmount),
    });

    return { status: moved.status, replayed: false };
  });

  if (!result.replayed) {
    options.logger.info({ event: "payment.card_to_card.submitted", attemptId: input.attemptId }, "Card-to-card payment submitted for review");
  }

  return { status: result.status };
}
