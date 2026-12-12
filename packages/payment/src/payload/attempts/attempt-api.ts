import type { PayloadRequest } from "payload";

import type { Redirect } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";
import type { StoredMoney } from "../invoices/invoice-api.js";

import { PaymentError } from "../../core/errors.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";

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
  destinationCard?: StoredCard | null;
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

/** The attempt holding `idempotencyKey` on `invoiceId`, if any (the stored unique `idempotencyScope`). */
export function findAttemptByIdempotencyKey(req: PayloadRequest, invoiceId: string, idempotencyKey: string): Promise<StoredAttempt | undefined> {
  return findOne(req, { idempotencyScope: { equals: `${invoiceId}:${idempotencyKey}` } });
}

/** Whether any attempt on the invoice is waiting for card-to-card review. */
export async function hasAttemptAwaitingReview(req: PayloadRequest, invoiceId: string): Promise<boolean> {
  return (await findOne(req, { and: [{ invoice: { equals: invoiceId } }, { status: { equals: "awaiting-review" } }] })) !== undefined;
}
