import type { PayloadRequest } from "payload";

import { convertMoney, money, type Money } from "@nexload-sdk/persian";

import type { AdapterDescriptor, InvoiceItem } from "../../adapter/types.js";
import type { InvoiceStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { refundBreakdown } from "../../core/refund.js";
import { loadAttempt } from "../attempts/attempt-api.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { REFUNDS_SLUG } from "../collections/refunds.js";
import { holdRow, transition, withTransaction } from "../db/transitions.js";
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

  await transition<InvoiceStatus>(req, INVOICES_SLUG, row.id, REFUNDABLE, { status, refundedAmount });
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
 *   when the task succeeds. Needs the method type's `cancel` (full) or `update` (partial)
 *   capability, else `REFUND_NOT_SUPPORTED`.
 *
 * Throws `INVALID_TRANSITION` unless the invoice was paid (`paid`, `partially-refunded`, or
 * `refunded`, which answers `REFUND_EXCEEDS_PAID`), `REFUND_EXCEEDS_PAID`, `ITEMS_SUM_MISMATCH` for bad lines, and `RefundAmountError` for an amount
 * that does not convert to the attempt's unit.
 */
export function refundInvoice(req: PayloadRequest, invoiceId: string, input: RefundInput, options: RefundOptions): Promise<RefundResult> {
  return withTransaction(req, async () => {
    if (!(await holdRow(req, INVOICES_SLUG, invoiceId, PAID_ONCE))) {
      throw new PaymentError("INVALID_TRANSITION", { invoiceId, reason: "invoice-not-paid" });
    }

    const row = (await loadInvoiceRow(req, invoiceId)) as StoredInvoice;

    if (row.paidAttempt === null || row.paidAttempt === undefined) throw new PaymentError("INVALID_TRANSITION", { invoiceId, reason: "no-paid-attempt" });

    const attempt = await loadAttempt(req, String(row.paidAttempt));
    const amounts = {
      baseAmount: readMoney(attempt.baseAmount),
      adjustmentAmount: readMoney(attempt.adjustmentAmount),
      payableAmount: readMoney(attempt.payableAmount),
    };
    const unit = amounts.baseAmount.unit;
    const base = inUnit(input.baseAmount, unit);

    if (!(base.amount > 0)) throw new RefundAmountError();

    const refunds = await holdingRefunds(req, row.id);
    const soFar = refundedSoFar(refunds, unit);
    const full = soFar.base.amount + base.amount === amounts.baseAmount.amount;

    if (input.mode === "provider") {
      const descriptor = options.methodTypes.find((candidate) => candidate.type === attempt.methodSnapshot.type);
      const capability = full ? "cancel" : "update";

      if (descriptor?.capabilities[capability] !== true) {
        throw new PaymentError("REFUND_NOT_SUPPORTED", { invoiceId, methodType: attempt.methodSnapshot.type, capability });
      }
      if (!full && input.items === undefined) throw new PaymentError("ITEMS_SUM_MISMATCH", { reason: "items-required" });
    }

    const remaining = remainingItems(toInvoice(row).items, refunds);
    const left = input.items === undefined ? remaining : subtractLines(remaining, input.items, base);
    const breakdown = refundBreakdown(amounts, soFar, base);
    const status: RefundStatus = input.mode === "manual" ? "recorded" : "queued";
    const recordedBy = req.user && req.user.collection === options.reviewerCollection ? { recordedBy: req.user.id } : {};
    const created = (await req.payload.create({
      collection: REFUNDS_SLUG as never,
      data: {
        invoice: row.id,
        attempt: attempt.id,
        amount: breakdown.total,
        baseAmount: base,
        reason: input.reason,
        kind: input.mode,
        status,
        ...recordedBy,
        ...(input.items === undefined ? {} : { items: input.items.map(({ id, quantity }) => ({ id, quantity })) }),
      } as never,
      req,
      overrideAccess: true,
      depth: 0,
    })) as unknown as { id: string | number };
    const refundId = String(created.id);

    if (input.mode === "manual") {
      const invoiceStatus = await applyRefund(req, { id: created.id, invoice: row.id, amount: breakdown.total, kind: "manual" });

      return { refundId, status, amount: breakdown.total, invoiceStatus };
    }

    if (full) {
      await queueTask(req, "cancel", attempt.id, { refundId, reason: input.reason, amount: breakdown.total });
    } else {
      const total = money(amounts.payableAmount.amount - soFar.total.amount - breakdown.total.amount, unit);

      await queueTask(req, "update", attempt.id, { refundId, reason: input.reason, refund: breakdown.total, amount: total, items: left });
    }

    return { refundId, status, amount: breakdown.total, invoiceStatus: row.status };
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
  const moved = await transition<RefundStatus, StoredRefund>(req, REFUNDS_SLUG, refundId, "queued", {
    status: "succeeded",
    ...(providerData === undefined ? {} : { providerData }),
  });

  if (moved) await applyRefund(req, { id: moved.id, invoice: moved.invoice, amount: readMoney(moved.amount), kind: "provider" });
}

/** A provider refund's task failed for good: refund `queued → failed`. It no longer holds any amount. */
export async function failProviderRefund(req: PayloadRequest, refundId: string, providerData: unknown): Promise<void> {
  await transition<RefundStatus>(req, REFUNDS_SLUG, refundId, "queued", { status: "failed", ...(providerData === undefined ? {} : { providerData }) });
}

/**
 * An admin retries a failed provider refund's task: refund `failed → queued`, unless refunds
 * recorded since would make it exceed the paid base (`REFUND_EXCEEDS_PAID`). Holds the invoice row on
 * the caller's transaction first.
 */
export async function requeueProviderRefund(req: PayloadRequest, refundId: string): Promise<void> {
  const refund = await loadRefund(req, refundId);

  if (!refund) return;
  if (!(await holdRow(req, INVOICES_SLUG, refund.invoice, REFUNDABLE))) {
    throw new PaymentError("INVALID_TRANSITION", { invoiceId: String(refund.invoice), reason: "invoice-not-refundable" });
  }

  const attempt = await loadAttempt(req, String(refund.attempt));
  const baseAmount = readMoney(attempt.baseAmount);
  const soFar = refundedSoFar(await holdingRefunds(req, refund.invoice), baseAmount.unit);

  if (soFar.base.amount + inUnit(readMoney(refund.baseAmount), baseAmount.unit).amount > baseAmount.amount) {
    throw new PaymentError("REFUND_EXCEEDS_PAID", { refundId });
  }

  await transition<RefundStatus>(req, REFUNDS_SLUG, refundId, "failed", { status: "queued" });
}
