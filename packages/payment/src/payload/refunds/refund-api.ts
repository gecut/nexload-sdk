import type { PayloadRequest } from "payload";

import { holdRow } from "@nexload-sdk/payload-db";
import { convertMoney, money, type Money } from "@nexload-sdk/persian";

import type { AdapterDescriptor, InvoiceItem } from "../../adapter/types.js";
import type { InvoiceStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { type AttemptAmounts, refundBreakdown } from "../../core/refund.js";
import { loadAttempt, type StoredAttempt } from "../attempts/attempt-api.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { REFUNDS_SLUG } from "../collections/refunds.js";
import { moveRow } from "../db/move-row.js";
import { withTransaction } from "../db/transactions.js";
import { writeEvent } from "../events/events.js";
import { loadInvoiceRow, readMoney, type StoredInvoice, toInvoice } from "../invoices/invoice-api.js";
import { queueTask } from "../tasks/queue.js";

export type RefundStatus = "recorded" | "queued" | "succeeded" | "failed";

export type RefundLine = { id: string; quantity: number };

export type RefundInput = {
  /** The base (pre-adjustment) amount to refund; its pro-rata adjustment share is added (spec 6.5). */
  baseAmount: Money;
  reason: string;
  /** `manual`: money moved outside the system. `provider`: the provider's cancel (full) or update (partial). */
  mode: "manual" | "provider";
  /** Refunded invoice lines. Required for a partial provider refund, whose update needs the remaining items. */
  items?: RefundLine[];
  /** Names this request on its invoice, so sending it again never makes a second refund. */
  idempotencyKey?: string;
};

export type RefundResult = { refundId: string; status: RefundStatus; amount: Money; invoiceStatus: InvoiceStatus };

export type RefundOptions = {
  methodTypes: readonly AdapterDescriptor[];
  /** Auth collection `recordedBy` points to. An admin from another collection is not recorded. */
  reviewerCollection: string;
};

/** A refund amount the engine cannot use, such as an IRR amount with no whole IRT value. */
export class RefundAmountError extends Error {
  readonly code = "INVALID_AMOUNT";

  constructor(options?: { cause?: unknown }) {
    super("INVALID_AMOUNT", options);
    this.name = "RefundAmountError";
  }
}

type StoredRefund = {
  id: string | number;
  invoice: string | number;
  attempt: string | number;
  amount: { amount?: number | null; unit?: string | null };
  baseAmount: { amount?: number | null; unit?: string | null };
  kind: "manual" | "provider";
  status: RefundStatus;
  reason?: string | null;
  items?: RefundLine[] | null;
};

/** Invoice statuses a refund applies to. */
const REFUNDABLE: readonly InvoiceStatus[] = ["paid", "partially-refunded"];
/** Invoice statuses a refund request is judged against: a fully refunded invoice answers `REFUND_EXCEEDS_PAID`. */
const PAID_ONCE: readonly InvoiceStatus[] = [...REFUNDABLE, "refunded"];
/** Refund statuses that hold part of the paid amount: everything but a failed provider refund. */
const HOLDING: readonly RefundStatus[] = ["recorded", "queued", "succeeded"];

function inUnit(value: Money, unit: Money["unit"]): Money {
  try {
    return convertMoney(value, unit);
  } catch (error) {
    // `convertMoney` throws RangeError for an IRR amount with no whole IRT value.
    if (error instanceof RangeError) throw new RefundAmountError({ cause: error });
    throw error;
  }
}

async function holdingRefunds(req: PayloadRequest, invoiceId: string | number): Promise<StoredRefund[]> {
  const found = await req.payload.find({
    collection: REFUNDS_SLUG as never,
    where: { and: [{ invoice: { equals: invoiceId } }, { status: { in: [...HOLDING] } }] },
    limit: 0,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return found.docs as unknown as StoredRefund[];
}

/**
 * The refund that an earlier call with the same key made, or undefined. Call it while the invoice row is held. Throws
 * `IDEMPOTENCY_CONFLICT` when that call asked for something else.
 */
async function findRepeated(req: PayloadRequest, scope: string, base: Money, input: RefundInput): Promise<StoredRefund | undefined> {
  const found = await req.payload.find({
    collection: REFUNDS_SLUG as never,
    where: { idempotencyScope: { equals: scope } },
    limit: 1,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });
  const refund = found.docs[0] as unknown as StoredRefund | undefined;

  if (!refund) return undefined;

  const isSame =
    refund.kind === input.mode &&
    refund.reason === input.reason &&
    inUnit(readMoney(refund.baseAmount), base.unit).amount === base.amount &&
    JSON.stringify(plainLines(refund.items ?? [])) === JSON.stringify(plainLines(input.items ?? []));

  if (!isSame) throw new PaymentError("IDEMPOTENCY_CONFLICT", { refundId: String(refund.id) });

  return refund;
}

/** The fields of refund lines in one order, as they are stored and compared. */
const plainLines = (lines: readonly RefundLine[]): RefundLine[] => lines.map(({ id, quantity }) => ({ id, quantity }));

/**
 * Throws `REFUND_IN_PROGRESS` while a provider refund waits for its task. A task carries the new total of the purchase,
 * and a task that waits for its next try can run after a newer one, so two of them could leave the provider with the
 * total of the older refund.
 */
function assertNoneInProgress(refunds: readonly StoredRefund[]): void {
  const queued = refunds.find(({ status }) => status === "queued");

  if (queued) throw new PaymentError("REFUND_IN_PROGRESS", { refundId: String(queued.id) });
}

/** Sum of base and total amounts already refunded or on their way, in `unit`. */
function refundedSoFar(refunds: readonly StoredRefund[], unit: Money["unit"]): { base: Money; total: Money } {
  let base = 0;
  let total = 0;

  for (const refund of refunds) {
    base += inUnit(readMoney(refund.baseAmount), unit).amount;
    total += inUnit(readMoney(refund.amount), unit).amount;
  }

  return { base: money(base, unit), total: money(total, unit) };
}

/** Invoice lines still unrefunded: the invoice's quantities minus every holding refund's lines. */
function remainingItems(items: readonly InvoiceItem[], refunds: readonly StoredRefund[]): InvoiceItem[] {
  const refunded = new Map<string, number>();

  for (const line of refunds.flatMap((refund) => refund.items ?? [])) refunded.set(line.id, (refunded.get(line.id) ?? 0) + line.quantity);

  return items.map((item) => ({ ...item, quantity: item.quantity - (refunded.get(item.id) ?? 0) })).filter((item) => item.quantity > 0);
}

/**
 * Checks the refunded lines against what is left of the invoice and against `base`: every line
 * names a remaining item, quantities are whole and within what remains, and the line totals equal
 * `base`. Returns the items left after this refund. Throws `ITEMS_SUM_MISMATCH` otherwise.
 */
function subtractLines(remaining: readonly InvoiceItem[], lines: readonly RefundLine[], base: Money): InvoiceItem[] {
  const wanted = new Map<string, number>();

  for (const line of lines) {
    if (typeof line.id !== "string" || !Number.isSafeInteger(line.quantity) || line.quantity < 1) {
      throw new PaymentError("ITEMS_SUM_MISMATCH", { reason: "line" });
    }
    wanted.set(line.id, (wanted.get(line.id) ?? 0) + line.quantity);
  }

  let sum = 0;

  for (const [id, quantity] of wanted) {
    const item = remaining.find((candidate) => candidate.id === id);

    if (!item || quantity > item.quantity) throw new PaymentError("ITEMS_SUM_MISMATCH", { itemId: id, reason: "quantity" });
    sum += quantity * inUnit(item.unitPrice, base.unit).amount;
  }

  if (sum !== base.amount) throw new PaymentError("ITEMS_SUM_MISMATCH", { expected: base.amount, actual: sum });

  return remaining.map((item) => ({ ...item, quantity: item.quantity - (wanted.get(item.id) ?? 0) })).filter((item) => item.quantity > 0);
}

function attemptAmounts(attempt: StoredAttempt): AttemptAmounts {
  return {
    baseAmount: readMoney(attempt.baseAmount),
    adjustmentAmount: readMoney(attempt.adjustmentAmount),
    payableAmount: readMoney(attempt.payableAmount),
  };
}

/** The provider task a provider refund needs, and the refund's total. `payload` lacks `refundId`. */
export type ProviderRefundPlan = { kind: "cancel" | "update"; amount: Money; payload: Record<string, unknown> };

/**
 * Builds a provider refund's task from the invoice as it stands, so creating a refund and retrying
 * a failed one send the provider the same, current numbers. `prior` is every other refund still
 * holding part of the payment.
 *
 * - Closes the base: `cancel` with `{ reason, amount }`; the total closes exactly at `paidAmount`.
 * - Otherwise: `update` with `{ reason, refund, amount: new total, items: remaining items }`. The
 *   remaining items always add up to the remaining base, the provider's fee line being recomputed
 *   by the adapter. So an update is refused with `REFUND_NOT_SUPPORTED` when the invoice repeats an
 *   item id, because a refund line names only the id. Such an invoice can still be cancelled (full
 *   refund) or refunded manually.
 *
 * After a manual refund the provider gets no more refunds of this payment: `REFUND_NOT_SUPPORTED` with the reason
 * `prior-manual-refund`. Nobody knows whether that money left through the provider's own panel or as cash, so the total
 * that the provider holds now is unknown, and a wrong one would give the manual part back a second time.
 *
 * Throws `REFUND_NOT_SUPPORTED` without the `cancel` / `update` capability, `ITEMS_SUM_MISMATCH`
 * for missing or bad lines, `REFUND_EXCEEDS_PAID` when it no longer fits.
 */
function planProviderRefund(input: {
  attempt: StoredAttempt;
  invoice: StoredInvoice;
  prior: readonly StoredRefund[];
  base: Money;
  lines: readonly RefundLine[] | undefined;
  reason: string;
  methodTypes: readonly AdapterDescriptor[];
}): ProviderRefundPlan {
  const { attempt, prior, base, lines, reason } = input;
  const amounts = attemptAmounts(attempt);
  const unit = amounts.baseAmount.unit;
  const soFar = refundedSoFar(prior, unit);
  const full = soFar.base.amount + base.amount === amounts.baseAmount.amount;
  const methodType = attempt.methodSnapshot.type;
  const capability = full ? "cancel" : "update";
  const descriptor = input.methodTypes.find((candidate) => candidate.type === methodType);

  if (descriptor?.capabilities[capability] !== true) throw new PaymentError("REFUND_NOT_SUPPORTED", { methodType, capability });

  if (prior.some((refund) => refund.kind === "manual")) {
    throw new PaymentError("REFUND_NOT_SUPPORTED", { methodType, capability, reason: "prior-manual-refund" });
  }

  // Checked before the item rules, so a refund that cannot fit says so whatever its lines.
  const breakdown = refundBreakdown(amounts, soFar, base);
  const invoiceItems = toInvoice(input.invoice).items;

  if (!full) {
    if (new Set(invoiceItems.map(({ id }) => id)).size < invoiceItems.length) {
      throw new PaymentError("REFUND_NOT_SUPPORTED", { methodType, capability, reason: "repeated-item-ids" });
    }
    if (lines === undefined) throw new PaymentError("ITEMS_SUM_MISMATCH", { reason: "items-required" });
  }

  const left = lines === undefined ? [] : subtractLines(remainingItems(invoiceItems, prior), lines, base);

  if (full) return { kind: "cancel", amount: breakdown.total, payload: { reason, amount: breakdown.total } };

  const total = money(amounts.payableAmount.amount - soFar.total.amount - breakdown.total.amount, unit);

  return { kind: "update", amount: breakdown.total, payload: { reason, refund: breakdown.total, amount: total, items: left } };
}

/**
 * Adds `amount` to the invoice's `refundedAmount` and sets its status to `refunded` once that
 * reaches `paidAmount` (else `partially-refunded`), then writes `onInvoiceRefunded` or
 * `onInvoicePartiallyRefunded`. Holds the invoice row first, so concurrent refunds add up instead
 * of overwriting each other. Runs on the caller's transaction.
 */
export async function applyRefund(
  req: PayloadRequest,
  refund: { id: string | number; invoice: string | number; amount: Money; kind: "manual" | "provider" },
): Promise<InvoiceStatus> {
  if (!(await holdRow(req, INVOICES_SLUG, refund.invoice, REFUNDABLE))) {
    throw new PaymentError("INVALID_TRANSITION", { invoiceId: String(refund.invoice), reason: "invoice-not-refundable" });
  }

  const row = (await loadInvoiceRow(req, refund.invoice)) as StoredInvoice;
  const paid = readMoney(row.paidAmount);
  const before = typeof row.refundedAmount?.amount !== "number" ? 0 : inUnit(readMoney(row.refundedAmount), paid.unit).amount;
  const refundedAmount = money(before + inUnit(refund.amount, paid.unit).amount, paid.unit);
  const status: InvoiceStatus = refundedAmount.amount >= paid.amount ? "refunded" : "partially-refunded";

  await moveRow<InvoiceStatus>(req, INVOICES_SLUG, row.id, REFUNDABLE, { status, refundedAmount });
  await writeEvent(req, status === "refunded" ? "onInvoiceRefunded" : "onInvoicePartiallyRefunded", row.id, {
    refundId: String(refund.id),
    kind: refund.kind,
    amount: refund.amount,
    refundedAmount,
  });

  return status;
}

/**
 * Admin refund of a paid invoice (spec 7.7), in one transaction that holds the invoice row. The
 * base amount is refunded with its pro-rata share of the method adjustment (`refundBreakdown`);
 * refunds still `recorded`, `queued` or `succeeded` count against what is left, and the final
 * refund closes exactly at `paidAmount`.
 *
 * - `manual`: a `recorded` refund row, `refundedAmount` and status updated, event written.
 * - `provider`: a `queued` refund row plus a provider task: `cancel` when this refund closes the
 *   base, otherwise `update` with the remaining items and the new total. The invoice changes only
 *   when the task succeeds. Built by `planProviderRefund`, which refuses with
 *   `REFUND_NOT_SUPPORTED` without the `cancel` (full) or `update` (partial) capability, and after a
 *   manual refund. One provider refund at a time: another
 *   one is `REFUND_IN_PROGRESS` until the task of the first has ended.
 *
 * A call with the `idempotencyKey` of an earlier one writes nothing and answers that refund as it
 * stands now (`isRepeated`), or throws `IDEMPOTENCY_CONFLICT` when it asks for something else. A
 * refused call stores nothing, so its key stays free.
 *
 * Throws `INVALID_TRANSITION` unless the invoice was paid (`paid`, `partially-refunded`, or
 * `refunded`, which answers `REFUND_EXCEEDS_PAID`), `REFUND_EXCEEDS_PAID`, `ITEMS_SUM_MISMATCH` for bad lines, and `RefundAmountError` for an amount
 * that does not convert to the attempt's unit.
 */
export function refundInvoice(
  req: PayloadRequest,
  invoiceId: string,
  input: RefundInput,
  options: RefundOptions,
): Promise<RefundResult & { isRepeated: boolean }> {
  return withTransaction(req, async () => {
    if (!(await holdRow(req, INVOICES_SLUG, invoiceId, PAID_ONCE))) {
      throw new PaymentError("INVALID_TRANSITION", { invoiceId, reason: "invoice-not-paid" });
    }

    const row = (await loadInvoiceRow(req, invoiceId)) as StoredInvoice;

    if (row.paidAttempt === null || row.paidAttempt === undefined) throw new PaymentError("INVALID_TRANSITION", { invoiceId, reason: "no-paid-attempt" });

    const attempt = await loadAttempt(req, String(row.paidAttempt));
    const amounts = attemptAmounts(attempt);
    const base = inUnit(input.baseAmount, amounts.baseAmount.unit);

    if (!(base.amount > 0)) throw new RefundAmountError();

    const scope = input.idempotencyKey === undefined ? undefined : `${row.id}:${input.idempotencyKey}`;
    const repeated = scope === undefined ? undefined : await findRepeated(req, scope, base, input);

    if (repeated) {
      return { refundId: String(repeated.id), status: repeated.status, amount: readMoney(repeated.amount), invoiceStatus: row.status, isRepeated: true };
    }

    const prior = await holdingRefunds(req, row.id);
    let amount: Money;
    let plan: ProviderRefundPlan | undefined;

    if (input.mode === "provider") {
      assertNoneInProgress(prior);
      plan = planProviderRefund({ attempt, invoice: row, prior, base, lines: input.items, reason: input.reason, methodTypes: options.methodTypes });
      amount = plan.amount;
    } else {
      if (input.items !== undefined) subtractLines(remainingItems(toInvoice(row).items, prior), input.items, base);
      amount = refundBreakdown(amounts, refundedSoFar(prior, base.unit), base).total;
    }

    const status: RefundStatus = plan ? "queued" : "recorded";
    const recordedBy = req.user && req.user.collection === options.reviewerCollection ? { recordedBy: req.user.id } : {};
    const created = (await req.payload.create({
      collection: REFUNDS_SLUG as never,
      data: {
        invoice: row.id,
        attempt: attempt.id,
        amount,
        baseAmount: base,
        reason: input.reason,
        kind: input.mode,
        status,
        ...recordedBy,
        ...(input.items === undefined ? {} : { items: plainLines(input.items) }),
        ...(scope === undefined ? {} : { idempotencyScope: scope }),
      } as never,
      req,
      overrideAccess: true,
      depth: 0,
    })) as unknown as { id: string | number };
    const refundId = String(created.id);

    if (!plan) {
      const invoiceStatus = await applyRefund(req, { id: created.id, invoice: row.id, amount, kind: "manual" });

      return { refundId, status, amount, invoiceStatus, isRepeated: false };
    }

    await queueTask(req, plan.kind, attempt.id, { refundId, ...plan.payload });

    return { refundId, status, amount, invoiceStatus: row.status, isRepeated: false };
  });
}

async function loadRefund(req: PayloadRequest, refundId: string): Promise<StoredRefund | undefined> {
  const found = await req.payload.find({
    collection: REFUNDS_SLUG as never,
    where: { id: { equals: refundId } },
    limit: 1,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  return found.docs[0] as unknown as StoredRefund | undefined;
}

/** A provider refund's task succeeded: refund `queued → succeeded`, then the invoice refund fields and event. */
export async function completeProviderRefund(req: PayloadRequest, refundId: string, providerData: unknown): Promise<void> {
  const moved = await moveRow<RefundStatus, StoredRefund>(req, REFUNDS_SLUG, refundId, "queued", {
    status: "succeeded",
    ...(providerData === undefined ? {} : { providerData }),
  });

  if (moved) await applyRefund(req, { id: moved.id, invoice: moved.invoice, amount: readMoney(moved.amount), kind: "provider" });
}

/** A provider refund's task failed for good: refund `queued → failed`. It no longer holds any amount. */
export async function failProviderRefund(req: PayloadRequest, refundId: string, providerData: unknown): Promise<void> {
  await moveRow<RefundStatus>(req, REFUNDS_SLUG, refundId, "queued", { status: "failed", ...(providerData === undefined ? {} : { providerData }) });
}

/**
 * An admin retries a failed provider refund's task. Holds the invoice row on the caller's
 * transaction, rebuilds the task from the invoice as it stands now (`planProviderRefund`: refunds
 * recorded since the failure change the new total, the remaining items, and turn an update that
 * now closes the base into `cancel`), moves the refund `failed → queued` with its recomputed total,
 * and returns the task kind and payload to queue. Throws `REFUND_IN_PROGRESS` while another provider
 * refund is queued, `REFUND_EXCEEDS_PAID` when it no longer fits, and whatever else `planProviderRefund` refuses.
 */
export async function requeueProviderRefund(
  req: PayloadRequest,
  refundId: string,
  methodTypes: readonly AdapterDescriptor[],
): Promise<{ kind: ProviderRefundPlan["kind"]; payload: Record<string, unknown> }> {
  const refund = await loadRefund(req, refundId);

  if (!refund || refund.status !== "failed") throw new PaymentError("INVALID_TRANSITION", { refundId, reason: "refund-not-failed" });
  if (!(await holdRow(req, INVOICES_SLUG, refund.invoice, PAID_ONCE))) {
    throw new PaymentError("INVALID_TRANSITION", { invoiceId: String(refund.invoice), reason: "invoice-not-paid" });
  }

  const attempt = await loadAttempt(req, String(refund.attempt));
  const invoice = (await loadInvoiceRow(req, refund.invoice)) as StoredInvoice;
  const prior = (await holdingRefunds(req, refund.invoice)).filter((other) => String(other.id) !== refundId);

  assertNoneInProgress(prior);

  const plan = planProviderRefund({
    attempt,
    invoice,
    prior,
    base: inUnit(readMoney(refund.baseAmount), readMoney(attempt.baseAmount).unit),
    lines: refund.items ?? undefined,
    reason: refund.reason ?? "",
    methodTypes,
  });

  if (!(await moveRow<RefundStatus>(req, REFUNDS_SLUG, refundId, "failed", { status: "queued", amount: plan.amount }))) {
    throw new PaymentError("INVALID_TRANSITION", { refundId, reason: "refund-not-failed" });
  }

  return { kind: plan.kind, payload: { refundId, ...plan.payload } };
}
