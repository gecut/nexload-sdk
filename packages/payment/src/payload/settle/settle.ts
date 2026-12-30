import type { PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";

import { withTransaction } from "@nexload-sdk/payload-db";

import type { AdapterDescriptor } from "../../adapter/types.js";
import type { AttemptStatus, InvoiceStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { addProviderRef, loadAttempt, type StoredAttempt, updateAttempt } from "../attempts/attempt-api.js";
import { ENDED, LIVE } from "../attempts/statuses.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { VERIFICATIONS_SLUG } from "../collections/verifications.js";
import { moveRow } from "../db/move-row.js";
import { writeEvent } from "../events/events.js";
import { type Invoice, loadInvoice, loadReferencedInvoiceRow, readMoney, toInvoice } from "../invoices/invoice-api.js";
import { queueTask } from "../tasks/queue.js";

/** What settling needs from the resolved plugin options. */
export type SettleOptions = {
  methodTypes: readonly AdapterDescriptor[];
  logger: Logger;
};

/** A provider (or reviewer) confirmation that the attempt's money arrived. */
export type SuccessfulVerification = {
  provider: string;
  authority: string;
  verifiedAmount: Money;
  /** Unique per success: `<provider>:<authority>`. A second row with the same key is refused by the database. */
  successKey: string;
  refNumber?: string;
  cardMasked?: string;
  providerData?: unknown;
  /** The references of this payment. They stay on the attempt whatever another report stored before the claim. */
  providerRef?: Record<string, unknown>;
};

export type VerificationRow = {
  provider: string;
  authority?: string | null;
  outcome: "succeeded" | "failed";
  verifiedAmount?: Money;
  refNumber?: string;
  cardMasked?: string;
  providerData?: unknown;
  successKey?: string;
};

export type SettleResult = {
  attemptStatus: AttemptStatus;
  invoiceStatus: InvoiceStatus;
  /** `true` when the attempt is paid but its invoice could not take the payment. Otherwise missing. */
  late?: true;
};

/** Invoice statuses a confirmed payment pays. Anything else, or an expired invoice, is a late success (spec 7.5). */
const PAYABLE_INVOICE: readonly InvoiceStatus[] = ["open", "awaiting-review"];

/** Appends a `payment-verifications` row on the request's transaction. */
export async function insertVerification(req: PayloadRequest, attemptId: string | number, row: VerificationRow): Promise<void> {
  await req.payload.create({
    collection: VERIFICATIONS_SLUG as never,
    data: { attempt: attemptId, receivedAt: new Date().toISOString(), ...row } as never,
    req,
    overrideAccess: true,
    depth: 0,
  });
}

/** Queues a provider `cancel` so a BNPL loan is not left active for a payment we will not keep. */
export async function queueCancelTask(req: PayloadRequest, attemptId: string | number, reason: string, amount: Money | undefined): Promise<void> {
  // The amount the provider holds, so the cancel asks for exactly what was charged.
  await queueTask(req, "cancel", attemptId, { reason, ...(amount === undefined ? {} : { amount }) });
}

function isLate(invoice: Invoice, now: Date): boolean {
  if (!PAYABLE_INVOICE.includes(invoice.status)) return true;

  // An open invoice past its expiry is no longer payable; a submission already under review still is.
  return invoice.status === "open" && invoice.expiresAt !== null && invoice.expiresAt.getTime() <= now.getTime();
}

/** Where an attempt and its invoice stand now. */
export async function settledStatuses(req: PayloadRequest, attempt: StoredAttempt): Promise<SettleResult & { invoiceId: string }> {
  const row = await loadReferencedInvoiceRow(req, attempt.invoice);
  const invoice = toInvoice(row);
  const isPaidAttempt = row.paidAttempt !== null && row.paidAttempt !== undefined && String(row.paidAttempt) === String(attempt.id);
  // Without adapter transactions this can run between the claim of an attempt and the update of its invoice. An
  // invoice that can still take a payment then says that this one is not late.
  const late = attempt.status === "paid" && !isPaidAttempt && isLate(invoice, new Date());

  return { attemptStatus: attempt.status, invoiceStatus: invoice.status, invoiceId: invoice.id, ...(late ? { late } : {}) };
}

/** Delivery is owed only when the adapter can deliver and flagged this purchase as needing it (spec 7.8). */
function deliveryStatus(descriptor: AdapterDescriptor | undefined, providerRef: Record<string, unknown>): "pending" | "not-required" {
  return descriptor?.capabilities.deliver === true && providerRef.requiresDelivery === true ? "pending" : "not-required";
}

/** `raced`: another request settled the attempt first; this one wrote nothing. */
type Settled = SettleResult & { outcome: "paid" | "late" | "raced"; invoiceId: string };

async function settle(req: PayloadRequest, attempt: StoredAttempt, verification: SuccessfulVerification, options: SettleOptions): Promise<Settled> {
  const attemptId = String(attempt.id);
  const claim = (from: readonly AttemptStatus[]) => updateAttempt(req, attempt.id, from, { status: "paid", nextReconcileAt: null });
  // Claiming the attempt makes this request the only one that settles it: a concurrent
  // confirmation finds the status moved and writes nothing.
  let claimed = await claim(LIVE);

  if (!claimed) {
    const current = await loadAttempt(req, attemptId);
    const ended = current.status !== "paid" && attempt.methodSnapshot.type !== CARD_TO_CARD_TYPE && ENDED.includes(current.status);

    if (ended) {
      // Failed, cancelled or expired first (earlier report, concurrent failure, reconciler), yet the provider confirms.
      options.logger.warn(
        { event: "payment.attempt.paid_after_end", attemptId, status: current.status, provider: verification.provider },
        "Provider confirmed a payment for an attempt that had already ended; settling it",
      );
      // Ended statuses only move to `paid`, so one retry from the status just read is enough.
      claimed = await claim([current.status]);
    }
  }

  if (!claimed) {
    const current = await loadAttempt(req, attemptId);

    if (current.status !== "paid") throw new PaymentError("INVALID_TRANSITION", { attemptId, status: current.status });

    return { ...(await settledStatuses(req, current)), outcome: "raced" };
  }

  // Without adapter transactions another report can replace a reference between the one of this payment and the claim.
  if (verification.providerRef) claimed = await addProviderRef(req, attempt.id, verification.providerRef, { isRecorded: true });

  const { successKey, ...row } = verification;

  await insertVerification(req, attempt.id, {
    provider: row.provider,
    authority: row.authority,
    outcome: "succeeded",
    verifiedAmount: row.verifiedAmount,
    successKey,
    ...(row.refNumber === undefined ? {} : { refNumber: row.refNumber }),
    ...(row.cardMasked === undefined ? {} : { cardMasked: row.cardMasked }),
    ...(row.providerData === undefined ? {} : { providerData: row.providerData }),
  });

  const now = new Date();
  const descriptor = options.methodTypes.find((candidate) => candidate.type === attempt.methodSnapshot.type);
  const invoice = await loadInvoice(req, String(attempt.invoice));
  const payable = readMoney(attempt.payableAmount);
  const paid = isLate(invoice, now)
    ? null
    : await moveRow<InvoiceStatus, { status: InvoiceStatus }>(req, INVOICES_SLUG, invoice.id, PAYABLE_INVOICE, {
        status: "paid",
        paidAttempt: attempt.id,
        paidAt: now.toISOString(),
        paidAmount: payable,
        delivery: { status: deliveryStatus(descriptor, claimed.providerRef ?? {}) },
      });
  const eventPayload = { attemptId: String(attempt.id), methodType: attempt.methodSnapshot.type, amount: payable };

  if (paid) {
    await writeEvent(req, "onInvoicePaid", attempt.invoice, eventPayload);

    return { attemptStatus: "paid", invoiceStatus: paid.status, outcome: "paid", invoiceId: invoice.id };
  }

  // The money exists but the invoice cannot take it: record it, keep the invoice as it is, tell the host.
  const current = await loadInvoice(req, invoice.id);

  const cancelQueued = descriptor?.requiresItems === true;

  // The task first: the event says that it exists, and a host that reads so gives no money back itself.
  if (cancelQueued) await queueCancelTask(req, attempt.id, "PAID_LATE", row.verifiedAmount);
  await writeEvent(req, "onInvoicePaidLate", attempt.invoice, { ...eventPayload, invoiceStatus: current.status, cancelQueued });

  return { attemptStatus: "paid", invoiceStatus: current.status, late: true, outcome: "late", invoiceId: invoice.id };
}

/**
 * Settles a confirmed payment, on the request's transaction (or its own): records the successful
 * verification, sets the attempt `paid`, and the invoice `paid` with `paidAttempt`, `paidAt`,
 * `paidAmount` (the attempt's payable amount) and `delivery.status`. When the invoice cannot take
 * the payment any more (cancelled, expired, already paid by another attempt) it is left unchanged
 * and `onInvoicePaidLate` is written instead of `onInvoicePaid`; a BNPL type also gets a `cancel`
 * task (spec 7.5), which the event tells with `cancelQueued`, and the result says `late`. A gateway attempt that already failed, was cancelled
 * or expired is still settled (warn-logged): the provider holds the money. If another request settled the attempt first,
 * returns the current statuses.
 */
export async function markPaid(
  req: PayloadRequest,
  attempt: StoredAttempt,
  verification: SuccessfulVerification,
  options: SettleOptions,
): Promise<SettleResult> {
  const settled = await withTransaction(req, () => settle(req, attempt, verification, options));
  const fields = { attemptId: String(attempt.id), invoiceId: settled.invoiceId, provider: verification.provider };

  if (settled.outcome === "late") {
    options.logger.warn({ event: "payment.invoice.paid_late", ...fields, invoiceStatus: settled.invoiceStatus }, "Payment confirmed for an invoice that can no longer take it; refund needed");
  } else if (settled.outcome === "paid") {
    options.logger.success({ event: "payment.invoice.paid", ...fields }, "Invoice paid");
  }

  return { attemptStatus: settled.attemptStatus, invoiceStatus: settled.invoiceStatus, ...(settled.late ? { late: settled.late } : {}) };
}
