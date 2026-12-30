import type { PayloadRequest, Where } from "payload";

import { touchRow } from "@nexload-sdk/payload-db";

import type { Redirect } from "../../adapter/types.js";

import { PaymentError } from "../../core/errors.js";
import { type AttemptStatus, sourcesOf } from "../../core/status.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { assertPayable, type Invoice, type StoredMoney } from "../invoices/invoice-api.js";

export type StoredCard = { number?: string | null; holderName?: string | null; bankName?: string | null };

/** An attempt row as Payload returns it at depth 0. */
export type StoredAttempt = {
  id: string | number;
  invoice: string | number;
  method?: string | number | null;
  methodSnapshot: { type: string; title: string; adjustmentPercent: number };
  baseAmount: StoredMoney;
  adjustmentAmount: StoredMoney;
  payableAmount: StoredMoney;
  idempotencyKey: string;
  authority?: string | null;
  redirect?: Redirect | null;
  providerRef?: Record<string, unknown> | null;
  status: AttemptStatus;
  failureCode?: string | null;
  expiresAt: string;
  /** The reconcile clock, see `clock.ts`. All three are null on rows from before they existed. */
  nextReconcileAt?: string | null;
  reconcileTries?: number | null;
  redirectedAt?: string | null;
  destinationCard?: StoredCard | null;
  trackingCode?: string | null;
  submittedAt?: string | null;
  updatedAt: string;
};

async function findOne(req: PayloadRequest, where: Record<string, unknown>): Promise<StoredAttempt | undefined> {
  const found = await req.payload.find({
    collection: ATTEMPTS_SLUG as never,
    where: where as never,
    limit: 1,
    depth: 0,
    pagination: false,
    req,
    overrideAccess: true,
  });

  return found.docs[0] as unknown as StoredAttempt | undefined;
}

/** Loads an attempt by id. Throws `ATTEMPT_NOT_FOUND` when there is none. */
export async function loadAttempt(req: PayloadRequest, attemptId: string): Promise<StoredAttempt> {
  const attempt = await findOne(req, { id: { equals: attemptId } });

  if (!attempt) throw new PaymentError("ATTEMPT_NOT_FOUND", { attemptId });

  return attempt;
}

/**
 * Changes an attempt that has one of the statuses `from` and meets every condition, as one update of the columns in
 * `data`. Returns the attempt as this update left it, or null when it did not match.
 *
 * Every move that can meet a payment goes through here. `transition` claims the status and then writes the whole row.
 * Without adapter transactions a payment can be recorded between the two, and the second write would undo it. Because
 * this is a database update, collection hooks do not run, so `data` never holds `authority`: a hook derives its key.
 */
export async function updateAttempt(
  req: PayloadRequest,
  id: string | number,
  from: readonly AttemptStatus[],
  data: Record<string, unknown>,
  conditions: readonly Where[] = [],
): Promise<StoredAttempt | null> {
  const doc: unknown = await req.payload.db.updateOne({
    collection: ATTEMPTS_SLUG as never,
    where: { and: [{ id: { equals: id } }, { status: { in: [...from] } }, ...conditions] },
    data,
    req,
    options: { atomic: true },
  });

  return doc as StoredAttempt | null;
}

/** Whether every value of `providerRef` is stored. A nested object in another key order counts as different, which costs one write. */
function holdsAll(stored: StoredAttempt["providerRef"], providerRef: Record<string, unknown>): boolean {
  return Object.entries(providerRef).every(([key, value]) => JSON.stringify(stored?.[key]) === JSON.stringify(value));
}

/** After this many lost races, only the status decides whether a merge may be written, so that a report never fails or loops here. */
const MAX_REF_RACES = 10;

/**
 * Adds the provider references of a report to the stored ones and returns the attempt as it now stands. A reported
 * value replaces the stored one, except on a paid attempt: a refund needs the references of the payment that was
 * recorded. Only the report that recorded the payment (`isRecorded`) replaces values there.
 *
 * In a transaction the touch holds the row. Without one, the write needs the status and `updatedAt` that were read,
 * and a report that comes too late reads and merges again.
 */
export async function addProviderRef(
  req: PayloadRequest,
  attemptId: string | number,
  providerRef: Record<string, unknown>,
  { isRecorded = false } = {},
): Promise<StoredAttempt> {
  await touchRow(req, ATTEMPTS_SLUG, attemptId, [...sourcesOf("paid"), "paid"]);

  for (let races = 0; ; races += 1) {
    const attempt = await loadAttempt(req, String(attemptId));
    const keepsStored = attempt.status === "paid" && !isRecorded;
    const merged = keepsStored ? { ...providerRef, ...attempt.providerRef } : { ...attempt.providerRef, ...providerRef };

    if (holdsAll(attempt.providerRef, merged)) return attempt;

    const asRead: Where[] = races < MAX_REF_RACES ? [{ updatedAt: { equals: attempt.updatedAt } }] : [];
    // Later than the time that was read, also within one millisecond, so that a concurrent merge sees this write.
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(attempt.updatedAt) + 1)).toISOString();
    const written = await updateAttempt(req, attempt.id, [attempt.status], { providerRef: merged, updatedAt }, asRead);

    if (written) return written;
  }
}

/** The attempt holding `idempotencyKey` on `invoiceId`, if any (the stored unique `idempotencyScope`). */
export function findAttemptByIdempotencyKey(req: PayloadRequest, invoiceId: string, idempotencyKey: string): Promise<StoredAttempt | undefined> {
  return findOne(req, { idempotencyScope: { equals: `${invoiceId}:${idempotencyKey}` } });
}

/** Whether any attempt on the invoice is waiting for card-to-card review. */
export async function hasAttemptAwaitingReview(req: PayloadRequest, invoiceId: string): Promise<boolean> {
  return (await findOne(req, { and: [{ invoice: { equals: invoiceId } }, { status: { equals: "awaiting-review" } }] })) !== undefined;
}

/**
 * Throws unless the invoice may take a new provider payment now: `REVIEW_PENDING` while a
 * card-to-card submission awaits review (one path at a time, spec 7.3), else `INVOICE_NOT_OPEN`
 * or `INVOICE_EXPIRED`.
 */
export async function assertPaymentPathOpen(req: PayloadRequest, invoice: Invoice): Promise<void> {
  if (invoice.status === "awaiting-review" || (await hasAttemptAwaitingReview(req, invoice.id))) {
    throw new PaymentError("REVIEW_PENDING", { invoiceId: invoice.id });
  }
  assertPayable(invoice);
}

/** Whether the attempt's TTL has run out. Expiring it is the reconciler's job; callers only refuse. */
export function isAttemptExpired(attempt: StoredAttempt, now = Date.now()): boolean {
  return new Date(attempt.expiresAt).getTime() <= now;
}
