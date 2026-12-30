import type { PayloadRequest, Where } from "payload";

import { claimField } from "@nexload-sdk/payload-db";
import { convertMoney, money, type Money } from "@nexload-sdk/persian";

import type { InvoiceItem } from "../../adapter/types.js";
import type { InvoiceStatus } from "../../core/status.js";

import { PaymentError } from "../../core/errors.js";
import { updateAttempt } from "../attempts/attempt-api.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { storedIdOf } from "../db/ids.js";
import { changeRow, moveRow } from "../db/move-row.js";
import { withTransaction } from "../db/transactions.js";
import { queueTask } from "../tasks/queue.js";

export type Invoice = {
  id: string;
  ref: { type: string; id: string };
  owner: string;
  amount: Money;
  items: InvoiceItem[];
  status: InvoiceStatus;
  expiresAt: Date | null;
};

export type CreateInvoiceInput = {
  ref: { type: string; id: string };
  /** Id of the owner, as the collection stores it or as a string. */
  owner: string | number;
  amount: Money;
  items?: InvoiceItem[];
  expiresAt?: Date;
};

export type StoredMoney = { amount?: number | null; unit?: string | null } | null | undefined;
type StoredItem = { itemId: string; title: string; quantity: number; unitPrice: StoredMoney };
export type DeliveryStatus = "not-required" | "pending" | "queued" | "delivered" | "failed";

/** An invoice row as Payload returns it at depth 0 (or with a populated owner). */
export type StoredInvoice = {
  id: string | number;
  ref: { type: string; refId: string };
  owner: string | number | { id: string | number };
  amount: StoredMoney;
  items?: StoredItem[] | null;
  status: InvoiceStatus;
  expiresAt?: string | null;
  paidAttempt?: string | number | null;
  paidAmount?: StoredMoney;
  refundedAmount?: StoredMoney;
  delivery?: { status?: DeliveryStatus | null; deliveredAt?: string | null; invoiceNumber?: string | null } | null;
};

/** Reads a stored `Money` group; throws when the row holds something else. */
export function readMoney(value: StoredMoney): Money {
  if (!value || typeof value.amount !== "number" || (value.unit !== "IRR" && value.unit !== "IRT")) {
    throw new TypeError("Stored row holds an invalid money value.");
  }

  return money(value.amount, value.unit);
}

/** Maps a stored invoice (depth 0 or populated owner) to the public shape. `itemId` becomes `id`. */
export function toInvoice(doc: StoredInvoice): Invoice {
  const owner = typeof doc.owner === "object" ? doc.owner.id : doc.owner;

  return {
    id: String(doc.id),
    ref: { type: doc.ref.type, id: doc.ref.refId },
    owner: String(owner),
    amount: readMoney(doc.amount),
    items: (doc.items ?? []).map((item) => ({
      id: item.itemId,
      title: item.title,
      quantity: item.quantity,
      unitPrice: readMoney(item.unitPrice),
    })),
    status: doc.status,
    expiresAt: doc.expiresAt ? new Date(doc.expiresAt) : null,
  };
}

/** Whether two amounts are equal once `a` is in `b`'s unit. An amount with no whole equivalent never matches. */
export function sameMoney(a: Money, b: Money): boolean {
  try {
    return convertMoney(a, b.unit).amount === b.amount;
  } catch (error) {
    // `convertMoney` throws RangeError for an IRR amount with no whole IRT value.
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/**
 * Throws `ITEMS_SUM_MISMATCH` unless every line is well formed (integer quantity >= 1, integer
 * price >= 0) and the line totals add up to `amount` exactly, in `amount`'s unit. Bad input is
 * the host's data, not a programmer error, so it is reported like a sum mismatch.
 */
export function assertItemsSum(amount: Money, items: readonly InvoiceItem[]): void {
  let sum = 0;

  for (const item of items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
      throw new PaymentError("ITEMS_SUM_MISMATCH", { itemId: item.id, reason: "quantity" });
    }
    if (!Number.isSafeInteger(item.unitPrice.amount) || item.unitPrice.amount < 0) {
      throw new PaymentError("ITEMS_SUM_MISMATCH", { itemId: item.id, reason: "unitPrice" });
    }

    let unitPrice: Money;

    try {
      unitPrice = convertMoney(item.unitPrice, amount.unit);
    } catch (error) {
      // `convertMoney` throws RangeError for a price that does not convert to a whole number.
      if (!(error instanceof RangeError)) throw error;
      throw new PaymentError("ITEMS_SUM_MISMATCH", { itemId: item.id, reason: "unitPrice" }, { cause: error });
    }

    sum += item.quantity * unitPrice.amount;
  }

  if (sum !== amount.amount) throw new PaymentError("ITEMS_SUM_MISMATCH", { expected: amount.amount, actual: sum });
}

/** `owner` as the collection stores it that the `owner` field of an invoice points to. */
function storedOwner(req: PayloadRequest, owner: string | number): string | number {
  const field = req.payload.collections[INVOICES_SLUG]?.config.flattenedFields.find(({ name }) => name === "owner");

  return field?.type === "relationship" && typeof field.relationTo === "string" ? storedIdOf(req, field.relationTo, owner) : owner;
}

export async function createInvoice(req: PayloadRequest, input: CreateInvoiceInput): Promise<Invoice> {
  const items = input.items ?? [];

  if (items.length > 0) assertItemsSum(input.amount, items);

  const doc = await req.payload.create({
    collection: INVOICES_SLUG as never,
    data: {
      ref: { type: input.ref.type, refId: input.ref.id },
      owner: storedOwner(req, input.owner),
      amount: input.amount,
      items: items.map((item) => ({ itemId: item.id, title: item.title, quantity: item.quantity, unitPrice: item.unitPrice })),
      ...(input.expiresAt ? { expiresAt: input.expiresAt.toISOString() } : {}),
    } as never,
    req,
    overrideAccess: true,
    depth: 0,
  });

  return toInvoice(doc as unknown as StoredInvoice);
}

/** Cancels the card-to-card attempts of the invoice that the customer has not submitted. No job ends them. */
async function cancelCardAttempts(req: PayloadRequest, invoiceId: string | number): Promise<void> {
  const found = await req.payload.find({
    collection: ATTEMPTS_SLUG as never,
    where: { and: [{ invoice: { equals: invoiceId } }, { status: { equals: "created" } }, { "methodSnapshot.type": { equals: CARD_TO_CARD_TYPE } }] },
    limit: 0,
    pagination: false,
    depth: 0,
    req,
    overrideAccess: true,
  });

  for (const { id } of found.docs) await updateAttempt(req, id, ["created"], { status: "cancelled" });
}

/**
 * Cancels an open invoice and, in the same transaction, its card-to-card attempts that were not submitted. Attempts at a
 * provider stay: a customer who is there can still pay, and that payment is recorded as a late one. Throws
 * `INVOICE_NOT_OPEN` when the invoice is in any other status.
 */
export async function cancelInvoice(req: PayloadRequest, id: string): Promise<Invoice> {
  return withTransaction(req, async () => {
    // The invoice before its attempts, in the order of `submitCardToCard`, so that the two never wait for each other.
    const cancelled = await moveRow<InvoiceStatus, StoredInvoice>(req, INVOICES_SLUG, id, "open", { status: "cancelled" });

    if (!cancelled) throw new PaymentError("INVOICE_NOT_OPEN", { invoiceId: id });

    await cancelCardAttempts(req, cancelled.id);

    return loadInvoice(req, String(cancelled.id));
  });
}

/** The stored invoice row, or undefined when there is none. */
export async function loadInvoiceRow(req: PayloadRequest, invoiceId: string | number): Promise<StoredInvoice | undefined> {
  const found = await req.payload.find({
    collection: INVOICES_SLUG as never,
    where: { id: { equals: invoiceId } },
    limit: 1,
    depth: 0,
    pagination: false,
    req,
    overrideAccess: true,
  });

  return found.docs[0] as unknown as StoredInvoice | undefined;
}

async function findInvoice(req: PayloadRequest, invoiceId: string): Promise<Invoice | undefined> {
  const doc = await loadInvoiceRow(req, invoiceId);

  return doc ? toInvoice(doc) : undefined;
}

/**
 * Loads an invoice for its owner, whatever its status. Missing invoices and other owners'
 * invoices both raise `NOT_OWNER`, so callers cannot probe which ids exist.
 */
export async function loadOwnedInvoice(req: PayloadRequest, invoiceId: string, ownerId: string): Promise<Invoice> {
  const invoice = await findInvoice(req, invoiceId);

  if (!invoice || invoice.owner !== ownerId) throw new PaymentError("NOT_OWNER", { invoiceId });

  return invoice;
}

/** The stored row of an invoice that an attempt refers to, so it must exist. */
export async function loadReferencedInvoiceRow(req: PayloadRequest, invoiceId: string | number): Promise<StoredInvoice> {
  const row = await loadInvoiceRow(req, invoiceId);

  if (!row) throw new TypeError(`Invoice ${invoiceId} referenced by an attempt does not exist.`);

  return row;
}

/** Loads an invoice by id for internal callers that already hold a reference to it (for example an attempt). */
export async function loadInvoice(req: PayloadRequest, invoiceId: string): Promise<Invoice> {
  return toInvoice(await loadReferencedInvoiceRow(req, invoiceId));
}

/** Throws `INVOICE_NOT_OPEN` or `INVOICE_EXPIRED` unless the invoice can take a payment now. */
export function assertPayable(invoice: Invoice): void {
  if (invoice.status !== "open") throw new PaymentError("INVOICE_NOT_OPEN", { invoiceId: invoice.id, status: invoice.status });
  if (invoice.expiresAt && invoice.expiresAt.getTime() <= Date.now()) throw new PaymentError("INVOICE_EXPIRED", { invoiceId: invoice.id });
}

/** Loads an invoice for a payer and checks it is open and not expired. */
export async function loadPayableInvoice(req: PayloadRequest, invoiceId: string, ownerId: string): Promise<Invoice> {
  const invoice = await loadOwnedInvoice(req, invoiceId, ownerId);

  assertPayable(invoice);

  return invoice;
}

export type MarkDeliveredInput = { deliveredAt: Date; invoiceNumber: string; products: string[] };

/** Delivery statuses `markDelivered` accepts: never delivered, or the last provider Delivery failed for good. */
const DELIVERABLE: readonly DeliveryStatus[] = ["pending", "failed"];

function assertDeliveryInput(input: MarkDeliveredInput): void {
  if (!(input.deliveredAt instanceof Date) || Number.isNaN(input.deliveredAt.getTime())) throw new TypeError("markDelivered: deliveredAt must be a valid Date.");
  if (typeof input.invoiceNumber !== "string" || input.invoiceNumber.trim().length === 0) throw new TypeError("markDelivered: invoiceNumber is required.");
  if (!Array.isArray(input.products) || input.products.length === 0 || input.products.some((p) => typeof p !== "string" || p.trim().length === 0)) {
    throw new TypeError("markDelivered: products must be a non-empty list of names.");
  }
}

/**
 * The host reports fulfilment of a paid invoice whose provider settles only after Delivery (spec
 * 7.8): `delivery.status` moves `pending | failed → queued` as one conditional update, the delivery
 * details are stored, and a `deliver` task is queued for API's worker, in one transaction. Any other
 * delivery status (`not-required`, which it also is after the provider cancelled the purchase, already
 * `queued` or `delivered`) is `DELIVERY_NOT_PENDING`: the
 * provider ignores new data on a second Delivery, so it is never sent twice. Malformed input is a
 * `TypeError`.
 */
export async function markDelivered(req: PayloadRequest, invoiceId: string, input: MarkDeliveredInput): Promise<Invoice> {
  assertDeliveryInput(input);

  return withTransaction(req, async () => {
    const row = await loadInvoiceRow(req, invoiceId);

    if (!row) throw new TypeError(`markDelivered: invoice ${invoiceId} does not exist.`);

    const deliveredAt = input.deliveredAt.toISOString();
    const invoiceNumber = input.invoiceNumber.trim();
    const data = { delivery: { status: "queued", deliveredAt, invoiceNumber } };
    const deliverable: Where = { "delivery.status": { in: [...DELIVERABLE] } };
    const queued =
      row.paidAttempt !== null &&
      row.paidAttempt !== undefined &&
      (await changeRow(req, INVOICES_SLUG, row.id, [deliverable], data, async () => {
        const isClaimed = await claimField(req, INVOICES_SLUG, row.id, "delivery_status", DELIVERABLE, "queued");

        return isClaimed ? req.payload.update({ collection: INVOICES_SLUG as never, id: row.id, data: data as never, req, overrideAccess: true, depth: 0 }) : null;
      }));

    if (!queued) throw new PaymentError("DELIVERY_NOT_PENDING", { invoiceId, deliveryStatus: row.delivery?.status ?? null });

    await queueTask(req, "deliver", row.paidAttempt as string | number, { deliveredAt, invoiceNumber, products: [...input.products] });

    return loadInvoice(req, invoiceId);
  });
}
