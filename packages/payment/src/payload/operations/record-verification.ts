import type { PayloadRequest } from "payload";

import type { Money } from "@nexload-sdk/persian";

import { holdRow, transition, withTransaction } from "@nexload-sdk/payload-db";

import type { VerifyStatus } from "../../adapter/types.js";
import type { AttemptStatus, InvoiceStatus } from "../../core/status.js";

import { isPaymentError, PaymentError } from "../../core/errors.js";
import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { VERIFICATIONS_SLUG } from "../collections/verifications.js";
import { writeEvent } from "../events/events.js";
import { loadInvoice, readMoney, sameMoney } from "../invoices/invoice-api.js";
import { insertVerification, markPaid, queueCancelTask, type SettleOptions } from "../settle/settle.js";

export type RecordVerificationOptions = SettleOptions;

export type RecordVerificationInput = {
  attemptId: string;
  result: {
    status: VerifyStatus;
    verifiedAmount?: Money;
    refNumber?: string;
    cardMasked?: string;
    failureCode?: string;
    providerData?: unknown;
    providerRef?: Record<string, unknown>;
  };
};

export type RecordVerificationResult = { attemptStatus: AttemptStatus; invoiceStatus: InvoiceStatus; invoiceId: string };

type Report = RecordVerificationInput["result"];

/** Statuses a provider result can still change. */
const VERIFIABLE: readonly AttemptStatus[] = ["redirected", "verifying"];
/** Ended statuses a provider success can still settle. */
const ENDED: readonly AttemptStatus[] = ["failed", "cancelled", "expired"];

const isSuccess = (report: Report) => report.status === "paid" || report.status === "already-verified";
const successKeyOf = (attempt: StoredAttempt) => `${attempt.methodSnapshot.type}:${attempt.authority ?? ""}`;

async function currentStatuses(req: PayloadRequest, attemptId: string): Promise<RecordVerificationResult> {
  const attempt = await loadAttempt(req, attemptId);
  const invoice = await loadInvoice(req, String(attempt.invoice));

  return { attemptStatus: attempt.status, invoiceStatus: invoice.status, invoiceId: invoice.id };
}

function insertFailedVerification(req: PayloadRequest, attempt: StoredAttempt, report: Report): Promise<void> {
  return insertVerification(req, attempt.id, {
    provider: attempt.methodSnapshot.type,
    authority: attempt.authority,
    outcome: "failed",
    ...(report.verifiedAmount === undefined ? {} : { verifiedAmount: report.verifiedAmount }),
    ...(report.refNumber === undefined ? {} : { refNumber: report.refNumber }),
    ...(report.cardMasked === undefined ? {} : { cardMasked: report.cardMasked }),
    ...(report.providerData === undefined ? {} : { providerData: report.providerData }),
  });
}

/**
 * Ends the attempt as `failed` or `cancelled` with a failed verification row; `failed` also writes
 * `onAttemptFailed`. Returns null when another request moved the attempt first (nothing written).
 */
async function endAttempt(
  req: PayloadRequest,
  attempt: StoredAttempt,
  report: Report,
  end: { status: "failed"; failureCode: string } | { status: "cancelled" },
): Promise<boolean> {
  const moved = await transition<AttemptStatus, StoredAttempt>(req, ATTEMPTS_SLUG, attempt.id, VERIFIABLE, end);

  if (!moved) return false;

  await insertFailedVerification(req, attempt, report);
  if (end.status === "failed") {
    await writeEvent(req, "onAttemptFailed", attempt.invoice, { attemptId: String(attempt.id), failureCode: end.failureCode });
  }

  return true;
}

/**
 * Throws unless the attempt can take this report; returns true when the report has nothing left to
 * change. A success for an attempt that ended (failed, cancelled, expired) still goes on to settle.
 */
function isSettledAlready(attempt: StoredAttempt, report: Report): boolean {
  if (attempt.status === "paid") return true;
  // Without an authority the attempt never reached a provider, so no provider result applies to it.
  if (!attempt.authority) throw new PaymentError("INVALID_TRANSITION", { attemptId: String(attempt.id), status: attempt.status });
  if (VERIFIABLE.includes(attempt.status)) return false;
  if (ENDED.includes(attempt.status)) return !isSuccess(report);

  throw new PaymentError("INVALID_TRANSITION", { attemptId: String(attempt.id), status: attempt.status });
}

/**
 * Records a wrong-amount success: ends a live attempt as `failed` (`AMOUNT_MISMATCH`), or, when the
 * attempt had already ended, writes the failed verification row and leaves its status. Returns
 * whether the provider's charge still needs cancelling: false when another request paid the attempt
 * meanwhile (a legitimate payment) or the mismatch was recorded before.
 */
async function recordMismatch(req: PayloadRequest, attempt: StoredAttempt, report: Report): Promise<boolean> {
  if (await endAttempt(req, attempt, report, { status: "failed", failureCode: "AMOUNT_MISMATCH" })) return true;

  const current = await loadAttempt(req, String(attempt.id));

  if (!ENDED.includes(current.status) || current.failureCode === "AMOUNT_MISMATCH") return false;

  await insertFailedVerification(req, current, report);

  return true;
}

async function hasCancelTask(req: PayloadRequest, attemptId: string | number): Promise<boolean> {
  const found = await req.payload.count({
    collection: TASKS_SLUG as never,
    where: { and: [{ attempt: { equals: attemptId } }, { kind: { equals: "cancel" } }] } as never,
    req,
    overrideAccess: true,
  });

  return found.totalDocs > 0;
}

async function apply(req: PayloadRequest, input: RecordVerificationInput, options: RecordVerificationOptions): Promise<RecordVerificationResult> {
  const attempt = await loadAttempt(req, input.attemptId);
  const { result: report } = input;

  if (isSettledAlready(attempt, report)) return currentStatuses(req, input.attemptId);

  const invoiceId = String(attempt.invoice);
  const type = attempt.methodSnapshot.type;

  if (isSuccess(report)) {
    const payable = readMoney(attempt.payableAmount);

    if (report.verifiedAmount && sameMoney(report.verifiedAmount, payable)) {
      const settled = await markPaid(
        req,
        attempt,
        {
          provider: type,
          authority: attempt.authority as string,
          verifiedAmount: report.verifiedAmount,
          successKey: successKeyOf(attempt),
          ...(report.refNumber === undefined ? {} : { refNumber: report.refNumber }),
          ...(report.cardMasked === undefined ? {} : { cardMasked: report.cardMasked }),
          ...(report.providerData === undefined ? {} : { providerData: report.providerData }),
          ...(report.providerRef === undefined ? {} : { providerRef: report.providerRef }),
        },
        options,
      );

      return { ...settled, invoiceId };
    }

    // Never settle an amount other than the one the customer agreed to (no amount counts as different).
    if (await recordMismatch(req, attempt, report)) {
      const requiresItems = options.methodTypes.find((candidate) => candidate.type === type)?.requiresItems === true;

      if (requiresItems && !(await hasCancelTask(req, attempt.id))) await queueCancelTask(req, attempt.id, "AMOUNT_MISMATCH", report.verifiedAmount);
    }
    // Logged even when the attempt had already ended: the provider holds an amount nobody agreed to.
    options.logger.error(
      { event: "payment.verification.amount_mismatched", attemptId: input.attemptId, invoiceId, provider: type, expected: payable, verified: report.verifiedAmount ?? null },
      "Provider verified an amount different from the attempt's payable amount",
    );
  } else if (report.status === "failed") {
    await endAttempt(req, attempt, report, { status: "failed", failureCode: report.failureCode ?? "GATEWAY_ERROR" });
  } else if (report.status === "cancelled") {
    await endAttempt(req, attempt, report, { status: "cancelled" });
  } else if (report.status === "retryable") {
    // Unresolved: only `updatedAt` moves, so the reconciler's oldest-first scan reaches newer attempts.
    await holdRow(req, ATTEMPTS_SLUG, attempt.id, VERIFIABLE);
  }
  // `pending` and `retryable` leave the attempt's status for the reconciler.

  return currentStatuses(req, input.attemptId);
}

async function hasSuccess(req: PayloadRequest, successKey: string): Promise<boolean> {
  const found = await req.payload.count({ collection: VERIFICATIONS_SLUG as never, where: { successKey: { equals: successKey } }, req, overrideAccess: true });

  return found.totalDocs > 0;
}

/**
 * `recordVerification` (spec 7.2 step 9). In one transaction: records the provider's result, checks
 * `verifiedAmount` against the attempt's `payableAmount` after unit conversion, moves the attempt
 * and invoice, and writes events. `paid`/`already-verified` with the right amount settle the
 * attempt (`markPaid`); a different or missing amount fails it with `AMOUNT_MISMATCH` (and queues a
 * `cancel` for the verified amount, for BNPL); `failed` and `cancelled` end it; `pending` and
 * `retryable` leave it `verifying`, and `retryable` also moves its `updatedAt` so the reconciler
 * scans newer attempts first. A success for an attempt that already failed, was cancelled or expired still settles
 * it (the provider holds the money); a report for a paid attempt returns the current statuses.
 */
export async function recordVerification(
  req: PayloadRequest,
  input: RecordVerificationInput,
  options: RecordVerificationOptions,
): Promise<RecordVerificationResult> {
  try {
    return await withTransaction(req, () => apply(req, input, options));
  } catch (error) {
    // Our own refusals stand. Anything else may be the insert losing the race on the unique
    // `successKey`. A failed statement aborts a PostgreSQL transaction, so the re-read runs after
    // the rollback, and only when no caller's transaction is still open on this request.
    if (isPaymentError(error) || (req.transactionID !== undefined && (await req.transactionID))) throw error;

    const attempt = await loadAttempt(req, input.attemptId);

    if (!attempt.authority || !(await hasSuccess(req, successKeyOf(attempt)))) throw error;

    options.logger.warn(
      { event: "payment.verification.record_raced", err: error, attemptId: input.attemptId },
      "Concurrent success for the same authority; returning the recorded result",
    );

    return currentStatuses(req, input.attemptId);
  }
}
