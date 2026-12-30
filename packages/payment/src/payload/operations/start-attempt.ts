import { commitTransaction, initTransaction, killTransaction, type PayloadRequest } from "payload";

import type { Logger } from "@nexload-sdk/logger";
import type { Money } from "@nexload-sdk/persian";

import { touchRow } from "@nexload-sdk/payload-db";

import type { InvoiceItem, Redirect } from "../../adapter/types.js";
import type { AttemptStatus } from "../../core/status.js";

import { isPaymentError, PaymentError } from "../../core/errors.js";
import { findAttemptByIdempotencyKey, isAttemptExpired, loadAttempt, modeOf, type StoredAttempt, type StoredCard, updateAttempt } from "../attempts/attempt-api.js";
import { restartWindow } from "../attempts/clock.js";
import { assertPaymentPathOpen, type PaymentPathOptions } from "../attempts/payment-path.js";
import { ATTEMPTS_SLUG } from "../collections/attempts.js";
import { INVOICES_SLUG } from "../collections/invoices.js";
import { METHODS_SLUG } from "../collections/methods.js";
import { CARD_TO_CARD_TYPE } from "../collections/shared.js";
import { storedIdOf } from "../db/ids.js";
import { type Invoice, loadInvoice, loadOwnedInvoice, readMoney, sameMoney } from "../invoices/invoice-api.js";
import { eligibleMethods, type ListMethodsOptions } from "./list-methods.js";

/** What starting an attempt needs from the resolved plugin options. */
export type StartAttemptOptions = ListMethodsOptions &
  PaymentPathOptions & {
    attemptTtlMs: number;
    logger: Logger;
  };

export type StartAttemptInput = {
  invoiceId: string;
  methodId: string;
  ownerId: string;
  idempotencyKey: string;
  expectedPayable: Money;
};

type Card = { number: string; holderName: string; bankName: string };

export type StartAttemptResult = {
  attemptId: string;
  status: AttemptStatus;
  payable: Money;
  methodType: string;
  mode: "sandbox" | "live";
  sealedCredentials: string | null;
  items?: InvoiceItem[];
  card?: Card;
  redirect?: Redirect;
  ref: Invoice["ref"];
};

/** The method columns starting needs, read from the database so the sealed blob is included. */
type MethodRow = {
  isEnabled?: boolean | null;
  mode: "sandbox" | "live";
  sealedCredentials?: string | null;
  cards?: (StoredCard & { isEnabled?: boolean | null })[] | null;
};

export async function readMethodRow(req: PayloadRequest, methodId: string | number): Promise<MethodRow | undefined> {
  const raw = (await req.payload.db.find({
    collection: METHODS_SLUG as never,
    where: { id: { equals: methodId } },
    limit: 1,
    pagination: false,
    req,
  })) as { docs: MethodRow[] };

  return raw.docs[0];
}

function toCard(card: StoredCard | null | undefined): Card | undefined {
  if (!card?.number) return undefined;

  return { number: card.number, holderName: card.holderName ?? "", bankName: card.bankName ?? "" };
}

export function relationId(value: unknown): string | undefined {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value !== null && typeof value === "object" && "id" in value) return String((value as { id: string | number }).id);

  return undefined;
}

/**
 * Whether the method still takes the payment of a `created` attempt: it is enabled, it did not go live since a sandbox
 * start, and the plugin knows its type, or, for card-to-card, the card that the attempt shows is still in use.
 */
function isStillOffered(attempt: StoredAttempt, method: MethodRow, options: StartAttemptOptions): boolean {
  const { type } = attempt.methodSnapshot;

  if (method.isEnabled !== true) return false;
  // A test payment must not settle the invoice of a method that takes real money now.
  if (attempt.methodSnapshot.mode === "sandbox" && method.mode === "live") return false;
  if (type !== CARD_TO_CARD_TYPE) return options.methodTypes.some((descriptor) => descriptor.type === type);

  if (!options.cardToCardEnabled) return false;

  return method.cards?.some((card) => card.isEnabled !== false && card.number === attempt.destinationCard?.number) ?? false;
}

/** The answer of a start for `attempt` as it stands. A redirect goes out only while it is `redirected`, card details only while it is `created`. */
function toResult(attempt: StoredAttempt, invoice: Invoice, method: MethodRow): StartAttemptResult {
  const { type } = attempt.methodSnapshot;
  const isCardToCard = type === CARD_TO_CARD_TYPE;
  const card = isCardToCard && attempt.status === "created" ? toCard(attempt.destinationCard) : undefined;

  return {
    attemptId: String(attempt.id),
    status: attempt.status,
    payable: readMoney(attempt.payableAmount),
    methodType: type,
    mode: modeOf(attempt, method),
    sealedCredentials: isCardToCard ? null : (method.sealedCredentials ?? null),
    ref: invoice.ref,
    ...(invoice.items.length > 0 ? { items: invoice.items } : {}),
    ...(card ? { card } : {}),
    ...(attempt.status === "redirected" && attempt.redirect ? { redirect: attempt.redirect } : {}),
  };
}

/**
 * Returns a stored attempt for a repeated `start` with its key. The key binds the method and the
 * expected amount: a different method or amount is `IDEMPOTENCY_CONFLICT`, never the old attempt.
 */
async function replay(
  req: PayloadRequest,
  stored: StoredAttempt,
  invoice: Invoice,
  input: StartAttemptInput,
  options: StartAttemptOptions,
): Promise<StartAttemptResult> {
  let attempt = stored;
  const methodId = relationId(attempt.method);

  if (methodId !== undefined && methodId !== input.methodId) {
    throw new PaymentError("IDEMPOTENCY_CONFLICT", { attemptId: String(attempt.id), reason: "method" });
  }
  if (!sameMoney(input.expectedPayable, readMoney(attempt.payableAmount))) {
    throw new PaymentError("IDEMPOTENCY_CONFLICT", { attemptId: String(attempt.id), reason: "amount" });
  }

  // A `created` attempt has not reached the provider yet; replaying it lets API start a payment,
  // so it must pass the same checks as a new one. Later statuses only report where the attempt is.
  // Card-to-card attempts do not expire by TTL: the customer may be mid-transfer.
  if (attempt.status === "created") {
    await assertPaymentPathOpen(req, invoice, options);
    if (attempt.methodSnapshot.type !== CARD_TO_CARD_TYPE && isAttemptExpired(attempt)) {
      throw new PaymentError("INVALID_TRANSITION", { attemptId: String(attempt.id), reason: "expired" });
    }
  }

  // The method was deleted since: API cannot continue a provider flow without its mode and credentials.
  const method = methodId === undefined ? undefined : await readMethodRow(req, methodId);

  // Disabled or gone live since, or its card was disabled: nobody pays with this attempt any more. A customer who is at
  // the provider already keeps the redirect.
  if (!method || (attempt.status === "created" && !isStillOffered(attempt, method, options))) {
    throw new PaymentError("METHOD_UNAVAILABLE", { attemptId: String(attempt.id) });
  }

  // The customer goes back to the provider, so the time to pay starts again. When the attempt moved on, its new
  // status decides: a redirect goes out only while it is `redirected`.
  if (attempt.status === "redirected" && !(await restartWindow(req, attempt))) attempt = await loadAttempt(req, String(attempt.id));

  return toResult(attempt, invoice, method);
}

/**
 * Throws unless the invoice is still `open` now that the new card-to-card attempt is stored, so nobody gets the card of
 * an invoice that was cancelled meanwhile. After this write `cancelInvoice` sees the attempt and ends it. The new
 * attempt is ended here for a database without transactions; elsewhere the throw takes it back.
 */
async function assertStillOpen(req: PayloadRequest, invoice: Invoice, attempt: StoredAttempt): Promise<void> {
  if (await touchRow(req, INVOICES_SLUG, invoice.id, ["open"])) return;

  await updateAttempt(req, attempt.id, ["created"], { status: "cancelled" });

  const { status } = await loadInvoice(req, invoice.id);

  throw new PaymentError(status === "awaiting-review" ? "REVIEW_PENDING" : "INVOICE_NOT_OPEN", { invoiceId: invoice.id, status });
}

/** Checks the invoice and method, prices the method now and inserts a `created` attempt with frozen amounts. */
async function createAttempt(req: PayloadRequest, invoice: Invoice, input: StartAttemptInput, options: StartAttemptOptions): Promise<StartAttemptResult> {
  await assertPaymentPathOpen(req, invoice, options);

  const option = (await eligibleMethods(req, invoice, options)).find((candidate) => candidate.methodId === input.methodId);

  if (!option) throw new PaymentError("METHOD_UNAVAILABLE", { invoiceId: invoice.id, methodId: input.methodId });

  // The customer agreed to the amount they were shown; charge nothing else.
  if (!sameMoney(input.expectedPayable, option.payable)) {
    throw new PaymentError("PRICE_CHANGED", { invoiceId: invoice.id, methodId: input.methodId, payable: option.payable });
  }

  const method = await readMethodRow(req, input.methodId);

  if (!method) throw new PaymentError("METHOD_UNAVAILABLE", { invoiceId: invoice.id, methodId: input.methodId });

  const isCardToCard = option.type === CARD_TO_CARD_TYPE;
  const card = isCardToCard ? toCard(method.cards?.find((candidate) => candidate.isEnabled !== false)) : undefined;

  if (isCardToCard && !card) throw new PaymentError("METHOD_UNAVAILABLE", { invoiceId: invoice.id, methodId: input.methodId });

  const doc = (await req.payload.create({
    collection: ATTEMPTS_SLUG as never,
    data: {
      invoice: storedIdOf(req, INVOICES_SLUG, invoice.id),
      method: storedIdOf(req, METHODS_SLUG, input.methodId),
      methodSnapshot: { type: option.type, title: option.title, adjustmentPercent: option.adjustment.percent, mode: method.mode },
      baseAmount: invoice.amount,
      adjustmentAmount: option.adjustment.amount,
      payableAmount: option.payable,
      idempotencyKey: input.idempotencyKey,
      status: "created",
      expiresAt: new Date(Date.now() + options.attemptTtlMs).toISOString(),
      ...(card ? { destinationCard: card } : {}),
    } as never,
    req,
    overrideAccess: true,
    depth: 0,
  })) as unknown as StoredAttempt;

  if (isCardToCard) await assertStillOpen(req, invoice, doc);

  return toResult(doc, invoice, method);
}

/**
 * `startAttempt` (spec 7.2 step 2). Owner check first, so a key cannot reveal another owner's
 * attempt; then the idempotency key; then a new attempt, in one transaction. When two starts
 * with one key race, the loser's insert hits the unique `idempotencyScope`; it rolls back and
 * returns the winner's attempt.
 */
export async function startAttempt(req: PayloadRequest, input: StartAttemptInput, options: StartAttemptOptions): Promise<StartAttemptResult> {
  const ownsTransaction = await initTransaction(req);
  let invoice: Invoice | undefined;

  try {
    invoice = await loadOwnedInvoice(req, input.invoiceId, input.ownerId);

    const existing = await findAttemptByIdempotencyKey(req, invoice.id, input.idempotencyKey);
    const result = existing ? await replay(req, existing, invoice, input, options) : await createAttempt(req, invoice, input, options);

    if (ownsTransaction) await commitTransaction(req);

    return result;
  } catch (error) {
    if (ownsTransaction) await killTransaction(req);

    // Our own refusals stand. Anything else may be the insert losing the race on `idempotencyScope`.
    // A failed statement aborts a PostgreSQL transaction, so the re-read runs after the rollback, and
    // only when no caller's transaction is still open on this request.
    // `req.transactionID` can be a promise of no transaction when the adapter runs without them.
    if (isPaymentError(error) || !invoice || (req.transactionID !== undefined && (await req.transactionID))) throw error;

    const raced = await findAttemptByIdempotencyKey(req, invoice.id, input.idempotencyKey);

    if (!raced) throw error;

    options.logger.warn(
      { event: "payment.attempt.start_raced", err: error, invoiceId: invoice.id, attemptId: String(raced.id) },
      "Concurrent start with the same idempotency key; returning the existing attempt",
    );

    return replay(req, raced, invoice, input, options);
  }
}
