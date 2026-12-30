import type { PayloadRequest } from "payload";

import type { Money } from "@nexload-sdk/persian";

import { withTransaction } from "@nexload-sdk/payload-db";

import type { AdapterDescriptor, VerifyStatus } from "../../adapter/types.js";

import { isPaymentError, PaymentError } from "../../core/errors.js";
import { addProviderRef, loadAttempt, type StoredAttempt, updateAttempt } from "../attempts/attempt-api.js";
import { endAbandoned, rescheduleAttempt, unwatchEnded } from "../attempts/clock.js";
import { ENDED, VERIFIABLE } from "../attempts/statuses.js";
import { TASKS_SLUG } from "../collections/tasks.js";
import { VERIFICATIONS_SLUG } from "../collections/verifications.js";
import { writeEvent } from "../events/events.js";
import { readMoney, sameMoney } from "../invoices/invoice-api.js";
import { insertVerification, markPaid, queueCancelTask, settledStatuses, type SettleOptions, type SettleResult } from "../settle/settle.js";
import { MISMATCH } from "../tasks/queue.js";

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
  /** References of the callback request. They only fill gaps: a stored one and one of the answer stand. */
  callbackRef?: Record<string, unknown>;
  /** API knows of no callback and the provider reports no payment: end the attempt once its window is over. */
  abandoned?: boolean;
};

export type RecordVerificationResult = SettleResult & { invoiceId: string };

type Report = RecordVerificationInput["result"];

const isSuccess = (report: Report) => report.status === "paid" || report.status === "already-verified";
const successKeyOf = (attempt: StoredAttempt) => `${attempt.methodSnapshot.type}:${attempt.authority ?? ""}`;

async function currentStatuses(req: PayloadRequest, attemptId: string): Promise<RecordVerificationResult> {
  return settledStatuses(req, await loadAttempt(req, attemptId));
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
 * Writes the failed verification row and `onAttemptFailed`. For a wrong amount the event carries both amounts and
 * whether the engine cancels at the provider itself, so the host knows without another read what is left to give back.
 */
async function writeFailure(req: PayloadRequest, attempt: StoredAttempt, report: Report, failureCode: string, cancelQueued = false): Promise<void> {
  const mismatch =
    failureCode === MISMATCH ? { expectedAmount: readMoney(attempt.payableAmount), verifiedAmount: report.verifiedAmount ?? null, cancelQueued } : {};

  await insertFailedVerification(req, attempt, report);
  await writeEvent(req, "onAttemptFailed", attempt.invoice, { attemptId: String(attempt.id), failureCode, ...mismatch });
}

type End = { status: "failed"; failureCode: string } | { status: "cancelled" };

/** Moves the attempt to its end. Returns whether this request did it. */
type EndMove = (end: End) => Promise<boolean>;

/** Ends an attempt that is still `redirected` or `verifying`. */
const endOpen =
  (req: PayloadRequest, attempt: StoredAttempt): EndMove =>
  async (end) =>
    (await updateAttempt(req, attempt.id, VERIFIABLE, { ...end, nextReconcileAt: null })) !== null;

/**
 * Ends the attempt as `failed` or `cancelled` with a failed verification row; `failed` also writes
 * `onAttemptFailed`. Returns false when another request moved the attempt first (nothing written).
 */
async function endAttempt(
  req: PayloadRequest,
  attempt: StoredAttempt,
  report: Report,
  end: End,
  move: EndMove = endOpen(req, attempt),
): Promise<boolean> {
  if (!(await move(end))) return false;

  await (end.status === "failed" ? writeFailure(req, attempt, report, end.failureCode) : insertFailedVerification(req, attempt, report));

  return true;
}

/**
 * Throws unless the attempt can take this report; returns true when the report has nothing left to
 * change. A success for an attempt that ended (failed, cancelled, expired) still goes on to settle, and
 * any report for an ended attempt that the worker asks about goes on to its reconcile clock.
 */
function isSettledAlready(attempt: StoredAttempt, report: Report): boolean {
  if (attempt.status === "paid") return true;
  // Without an authority the attempt never reached a provider, so no provider result applies to it.
  if (!attempt.authority) throw new PaymentError("INVALID_TRANSITION", { attemptId: String(attempt.id), status: attempt.status });
  if (VERIFIABLE.includes(attempt.status)) return false;
  if (ENDED.includes(attempt.status)) return !isSuccess(report) && !attempt.nextReconcileAt;

  throw new PaymentError("INVALID_TRANSITION", { attemptId: String(attempt.id), status: attempt.status });
}

/**
 * Marks the attempt with the mismatch. A live one ends as `failed`; one that had already ended keeps its status and
 * only gets the failure code, in one conditional update that lets a single report win. Returns whether this report did
 * it: false when another request paid the attempt meanwhile (a legitimate payment) or the mismatch was recorded before.
 */
async function claimMismatch(req: PayloadRequest, attempt: StoredAttempt): Promise<boolean> {
  if (await endOpen(req, attempt)({ status: "failed", failureCode: MISMATCH })) return true;

  const current = await loadAttempt(req, String(attempt.id));

  if (!ENDED.includes(current.status)) return false;

  return (await updateAttempt(req, current.id, [current.status], { failureCode: MISMATCH }, [{ failureCode: { not_equals: MISMATCH } }])) !== null;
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

/**
 * Records a wrong-amount success once per attempt, with a failed verification row and `onAttemptFailed`. With
 * `needsCancel` it also queues a provider `cancel` for the verified amount, unless the attempt has one.
 */
async function recordMismatch(req: PayloadRequest, attempt: StoredAttempt, report: Report, needsCancel: boolean): Promise<void> {
  if (!(await claimMismatch(req, attempt))) return;

  // The task first: the event says that it exists, and a host that reads so gives no money back itself.
  if (needsCancel && !(await hasCancelTask(req, attempt.id))) await queueCancelTask(req, attempt.id, MISMATCH, report.verifiedAmount);
  await writeFailure(req, attempt, report, MISMATCH, needsCancel);
}

type Timing = AdapterDescriptor["timing"] | undefined;

const isUnfinished = (report: Report) => report.status === "pending" || report.status === "retryable";

/**
 * A report without a payment for an ended attempt that the worker asks about. A final answer stops the asking.
 * `abandoned` stops it only when the attempt is due: a later time means that a callback came after the worker asked.
 */
async function applyToEnded(req: PayloadRequest, attempt: StoredAttempt, input: RecordVerificationInput, timing: Timing): Promise<void> {
  const isDue = Date.parse(attempt.nextReconcileAt as string) <= Date.now();

  if (isUnfinished(input.result) && !(input.abandoned === true && isDue)) {
    await rescheduleAttempt(req, attempt, timing);
  } else {
    await unwatchEnded(req, attempt);
  }
}

/** A report without a payment for an open attempt: ends it, or sets the time of the next question. */
async function applyToOpen(
  req: PayloadRequest,
  attempt: StoredAttempt,
  { result: report, abandoned = false }: RecordVerificationInput,
  timing: Timing,
  options: RecordVerificationOptions,
): Promise<void> {
  if (report.status === "cancelled") {
    await endAttempt(req, attempt, report, { status: "cancelled" });

    return;
  }
  if (report.status === "failed") {
    const end = { status: "failed", failureCode: report.failureCode ?? "GATEWAY_ERROR" } as const;
    const move: EndMove | undefined = abandoned ? (to) => endAbandoned(req, attempt, timing, to) : undefined;

    // Without `abandoned`, an attempt that did not end here has ended or was paid elsewhere.
    if ((await endAttempt(req, attempt, report, end, move)) || !abandoned) return;
  } else if (abandoned && (await endAbandoned(req, attempt, timing, { status: "expired" }))) {
    options.logger.info(
      { event: "payment.attempt.expired_unpaid", attemptId: String(attempt.id), invoiceId: String(attempt.invoice), provider: attempt.methodSnapshot.type },
      "Attempt expired: its window is over and the provider reports no payment",
    );

    return;
  }

  await rescheduleAttempt(req, attempt, timing);
}

async function apply(req: PayloadRequest, input: RecordVerificationInput, options: RecordVerificationOptions): Promise<RecordVerificationResult> {
  const { result: report } = input;
  let attempt = await loadAttempt(req, input.attemptId);
  let isSettled = isSettledAlready(attempt, report);

  // First, and whatever the answer: a cancel, a refund or the next inquiry needs what the provider sent.
  if (report.providerRef ?? input.callbackRef) {
    attempt = await addProviderRef(req, attempt.id, report.providerRef ?? {}, { callbackRef: input.callbackRef });
    isSettled = isSettledAlready(attempt, report);
  }
  if (isSettled) return currentStatuses(req, input.attemptId);

  const invoiceId = String(attempt.invoice);
  const type = attempt.methodSnapshot.type;
  const descriptor = options.methodTypes.find((candidate) => candidate.type === type);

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
    await recordMismatch(req, attempt, report, descriptor?.requiresItems === true);
    // Logged even when the attempt had already ended: the provider holds an amount nobody agreed to.
    options.logger.error(
      { event: "payment.verification.amount_mismatched", attemptId: input.attemptId, invoiceId, provider: type, expected: payable, verified: report.verifiedAmount ?? null },
      "Provider verified an amount different from the attempt's payable amount",
    );
    // The provider's answer is final, and it is no payment for this attempt.
    if (ENDED.includes(attempt.status)) await unwatchEnded(req, attempt);
  } else if (ENDED.includes(attempt.status)) {
    await applyToEnded(req, attempt, input, descriptor?.timing);
  } else {
    await applyToOpen(req, attempt, input, descriptor?.timing, options);
  }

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
 * `retryable` leave its status and set the time of the next question (`rescheduleAttempt`). A `providerRef`
 * is stored whatever the answer, and a `callbackRef` where the attempt has no value (`addProviderRef`).
 * With `abandoned`, an attempt that is still `redirected` after its window ends instead: `expired`, or
 * `failed` when the report says so. A success for an attempt that already failed, was cancelled or
 * expired still settles it (the provider holds the money); any other report for such an attempt only
 * moves or stops its reconcile clock. A report for a paid attempt returns the current statuses.
 * The result carries `late` when the attempt is paid but its invoice could not take the payment.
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
