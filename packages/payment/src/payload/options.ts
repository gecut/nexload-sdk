import type { PayloadRequest } from "payload";

import { type Logger, logger as rootLogger } from "@nexload-sdk/logger";
import { money, type Money } from "@nexload-sdk/persian";

import type { AdapterDescriptor } from "../adapter/types.js";

import { fromBase64Url } from "../seal/base64url.js";
import { deriveKeyId } from "../seal/seal.js";

export const CARD_TO_CARD_TYPE = "card-to-card";

export const paymentEventNames = [
  "onInvoicePaid",
  "onInvoicePaidLate",
  "onInvoiceRefunded",
  "onInvoicePartiallyRefunded",
  "onInvoiceDelivered",
  "onAttemptFailed",
  "onCardToCardSubmitted",
  "onCardToCardRejected",
  "onCardToCardReviewOverdue",
  "onTaskFailed",
] as const;

export type PaymentEventName = (typeof paymentEventNames)[number];

export type PaymentEvent = { name: PaymentEventName; invoiceId: string; payload: unknown };

export type PaymentEventHandlers = Record<
  PaymentEventName,
  (event: PaymentEvent, req: PayloadRequest) => Promise<void> | void
>;

export type PaymentPluginOptions = {
  /** Public half of the API's seal key pair. CMS seals credentials with it and can never open them. */
  sealPublicKey: { keyId: string; publicKey: string };
  /** Shared secret API sends as `Authorization: Bearer <serviceToken>` on every operation call. */
  serviceToken: string;
  /** Slug of the collection invoice owners live in. */
  ownerCollection: string;
  /** Decides who is a payment admin. Used by every admin access rule; there is no default. */
  isAdmin: (req: PayloadRequest) => boolean;
  methodTypes: readonly AdapterDescriptor[];
  cardToCard?: { enabled: boolean };
  /** Upload collection for card-to-card receipts. Without it, attempts have no `receipt` field. */
  receiptUploadCollection?: string;
  roundingStep?: Money;
  attemptTtlMs?: number;
  overdueDeliveryMs?: number;
  events?: Partial<PaymentEventHandlers>;
  logger?: Logger;
};

export type ResolvedPaymentOptions = Readonly<{
  sealPublicKey: { keyId: string; publicKey: string };
  serviceToken: string;
  ownerCollection: string;
  isAdmin: (req: PayloadRequest) => boolean;
  methodTypes: readonly AdapterDescriptor[];
  cardToCardEnabled: boolean;
  receiptUploadCollection: string | undefined;
  roundingStep: Money;
  attemptTtlMs: number;
  overdueDeliveryMs: number;
  events: Partial<PaymentEventHandlers>;
  logger: Logger;
}>;

const DEFAULT_ATTEMPT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_OVERDUE_DELIVERY_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_SERVICE_TOKEN_LENGTH = 32;

function sealKeyMatches(key: { keyId: string; publicKey: string } | undefined): boolean {
  if (typeof key?.keyId !== "string" || typeof key.publicKey !== "string") return false;

  try {
    const bytes = fromBase64Url(key.publicKey);

    return bytes.length === 32 && deriveKeyId(bytes) === key.keyId;
  } catch {
    // A malformed key is reported by the caller as a TypeError.
    return false;
  }
}

/** Validates plugin options at config time and fills in defaults. Throws `TypeError` on misconfiguration. */
export function resolvePaymentOptions(options: PaymentPluginOptions): ResolvedPaymentOptions {
  const { sealPublicKey, serviceToken, ownerCollection, isAdmin, methodTypes } = options;

  if (typeof isAdmin !== "function") throw new TypeError("paymentPlugin requires isAdmin.");
  if (typeof ownerCollection !== "string" || ownerCollection.length === 0) {
    throw new TypeError("paymentPlugin requires ownerCollection.");
  }
  if (typeof serviceToken !== "string" || serviceToken.length < MIN_SERVICE_TOKEN_LENGTH) {
    throw new TypeError(`paymentPlugin requires a serviceToken of at least ${MIN_SERVICE_TOKEN_LENGTH} characters.`);
  }
  if (!sealKeyMatches(sealPublicKey)) {
    throw new TypeError("paymentPlugin: sealPublicKey.keyId does not match sealPublicKey.publicKey.");
  }

  const types = new Set<string>();

  for (const descriptor of methodTypes) {
    if (descriptor.type === CARD_TO_CARD_TYPE) throw new TypeError(`paymentPlugin: method type "${CARD_TO_CARD_TYPE}" is reserved.`);
    if (types.has(descriptor.type)) throw new TypeError(`paymentPlugin: duplicate method type "${descriptor.type}".`);
    types.add(descriptor.type);
  }

  const attemptTtlMs = options.attemptTtlMs ?? DEFAULT_ATTEMPT_TTL_MS;
  const overdueDeliveryMs = options.overdueDeliveryMs ?? DEFAULT_OVERDUE_DELIVERY_MS;

  if (!(attemptTtlMs > 0)) throw new TypeError("paymentPlugin: attemptTtlMs must be positive.");
  if (!(overdueDeliveryMs > 0)) throw new TypeError("paymentPlugin: overdueDeliveryMs must be positive.");

  const roundingStep = options.roundingStep ?? money(1, "IRT");

  if (!(roundingStep.amount > 0)) throw new TypeError("paymentPlugin: roundingStep must be positive.");

  return Object.freeze({
    sealPublicKey: { keyId: sealPublicKey.keyId, publicKey: sealPublicKey.publicKey },
    serviceToken,
    ownerCollection,
    isAdmin,
    methodTypes: [...methodTypes],
    cardToCardEnabled: options.cardToCard?.enabled === true,
    receiptUploadCollection: options.receiptUploadCollection,
    roundingStep: money(roundingStep.amount, roundingStep.unit),
    attemptTtlMs,
    overdueDeliveryMs,
    events: { ...options.events },
    logger: (options.logger ?? rootLogger).child({ module: "payment.payload" }),
  });
}
