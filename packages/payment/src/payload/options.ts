import type { PayloadRequest, TaskConfig } from "payload";

import type { CMSOperationSettledEvent } from "@nexload-sdk/payload-operations/server";

import { type Logger, logger as rootLogger } from "@nexload-sdk/logger";
import { money, type Money } from "@nexload-sdk/persian";
import { createSealer } from "@nexload-sdk/seal";

import type { AdapterDescriptor } from "../adapter/types.js";

import { PAYMENT_SEAL_PURPOSE } from "../core/seal.js";
import { CARD_TO_CARD_TYPE, type PaymentEventName } from "./collections/shared.js";

export { type PaymentEventName, paymentEventNames } from "./collections/shared.js";

/**
 * An event as a handler gets it. The shape of `payload` depends on the name. Three of them decide about money:
 * - `onAttemptFailed` has `attemptId` and `failureCode`. With `AMOUNT_MISMATCH` the provider holds an amount that nobody agreed to, and
 *   the payload has `expectedAmount`, `verifiedAmount` (`null` when the provider named none) and `cancelQueued`. This
 *   event also comes for an attempt that had already ended, once per attempt.
 * - `onInvoicePaidLate` has `attemptId`, `methodType`, `amount`, `invoiceStatus` and `cancelQueued`.
 * - `onTaskFailed` has `taskId`, `kind`, `attemptId`, `tries` and `error`, and `refundId` for a refund.
 *
 * When `cancelQueued` is true the engine already asks the provider to cancel, so do not give the money back yourself.
 * When `cancelQueued` is false the engine does nothing about it.
 *
 * If that cancel fails for good, `onTaskFailed` comes with the `kind` `cancel` and the same `attemptId`. The engine has
 * then stopped trying, and it is yours to settle. It does not mean that the provider still holds the money: a call whose
 * answer was lost can have worked, as after `GATEWAY_TIMEOUT`, `GATEWAY_ERROR`, `PENDING` or `REPORT_MISSING`, and
 * `error` names only the last try. So always check at the provider first whether the cancel took effect. If it did not,
 * either retry the task in the panel or give the money back by hand, never both. The same goes for a failed refund.
 *
 * There is no `onTaskFailed` when nobody needs the task any more: the delivery of a purchase that the provider cancelled,
 * and the cancel of a wrong amount once the right amount paid the attempt.
 */
export type PaymentEvent = { name: PaymentEventName; invoiceId: string; payload: unknown };

export type PaymentEventHandlers = Record<
  PaymentEventName,
  (event: PaymentEvent, req: PayloadRequest) => Promise<void> | void
>;

/** The value of `schedule` of a Payload task. */
type Schedules = NonNullable<TaskConfig["schedule"]>;

/** The part of a task config that schedules it. Empty without a schedule, because Payload adds a global and a column for any. */
export type TaskSchedule = Pick<TaskConfig, "schedule">;

export type PaymentPluginOptions = {
  /** SPKI PEM of the API's seal public key. CMS seals credentials with it and can never open them. */
  sealPublicKey: string;
  /** Shared secret API sends as `Authorization: Bearer <serviceToken>` on every operation call. */
  serviceToken: string;
  /** Slug of the collection invoice owners live in. */
  ownerCollection: string;
  /** Decides who is a payment admin. Used by every admin access rule; there is no default. */
  isAdmin: (req: PayloadRequest) => boolean;
  methodTypes: readonly AdapterDescriptor[];
  cardToCard?: { enabled: boolean };
  /**
   * Adds a "Test connection" button to the methods whose type can check its credentials. `url` is the address of the
   * route where API mounts `handleConnectionTest`, as CMS reaches it. CMS sends the sealed credentials there with
   * `serviceToken`, so API needs the same `serviceToken`. This is the only request that CMS sends.
   */
  connectionTest?: { url: string };
  /**
   * Upload collection for card-to-card receipts. It must be in the config already when `paymentPlugin` runs, or the
   * build of the config throws a `TypeError`. Without it, attempts have no `receipt` field.
   */
  receiptUploadCollection?: string;
  roundingStep?: Money;
  /**
   * Refuse a new payment with `VERIFICATION_IN_PROGRESS` while another payment of the invoice is being verified, so a
   * customer whose result is still open is less likely to pay twice. It ends 5 minutes after the provider's verify
   * window. It refuses new starts and redirects only: a customer who already has a second redirect can still pay there,
   * and that payment comes as `onInvoicePaidLate`.
   * Default false. API must be on the same version, or it reports the refusal as an unknown error.
   */
  blockWhileVerifying?: boolean;
  attemptTtlMs?: number;
  overdueDeliveryMs?: number;
  events?: Partial<PaymentEventHandlers>;
  /**
   * When Payload queues the tasks of the plugin. Default none: the host queues them itself. A schedule makes Payload add
   * the global `payload-jobs-stats` and the field `meta` of `payload-jobs`, which needs a migration. The jobs still run
   * only where the host runs its queue, for example with `jobs.autoRun`.
   */
  schedules?: {
    /** `REDISPATCH_TASK_SLUG`: gives events that no handler took yet to their handler again. Each minute is a good value. */
    redispatchEvents?: Schedules;
    /** `REVIEW_OVERDUE_TASK_SLUG`: reports card-to-card submissions that wait longer than their method allows. */
    reviewOverdue?: Schedules;
  };
  /** Called after each call of a payment operation, also for a refused one. The response does not wait for it. */
  onSettled?: (event: CMSOperationSettledEvent) => Promise<void> | void;
  /** Log each internal failure of an operation through Payload's logger. Default true; `false` needs `onSettled`. */
  logFailures?: boolean;
  logger?: Logger;
};

export type ResolvedPaymentOptions = Readonly<{
  sealPublicKey: string;
  serviceToken: string;
  ownerCollection: string;
  isAdmin: (req: PayloadRequest) => boolean;
  methodTypes: readonly AdapterDescriptor[];
  cardToCardEnabled: boolean;
  connectionTestUrl: string | undefined;
  receiptUploadCollection: string | undefined;
  roundingStep: Money;
  blockWhileVerifying: boolean;
  attemptTtlMs: number;
  overdueDeliveryMs: number;
  events: Partial<PaymentEventHandlers>;
  redispatchSchedule: TaskSchedule;
  reviewOverdueSchedule: TaskSchedule;
  logger: Logger;
}>;

const DEFAULT_ATTEMPT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_OVERDUE_DELIVERY_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_SERVICE_TOKEN_LENGTH = 32;

const toSchedule = (schedule: Schedules | undefined): TaskSchedule => (schedule && schedule.length > 0 ? { schedule } : {});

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

  try {
    createSealer({ publicKey: sealPublicKey, purpose: PAYMENT_SEAL_PURPOSE });
  } catch {
    // The seal error is dropped on purpose: the value is key material.
    throw new TypeError("paymentPlugin: sealPublicKey must be an SPKI PEM public key.");
  }

  const types = new Set<string>();

  for (const descriptor of methodTypes) {
    if (descriptor.type === CARD_TO_CARD_TYPE) throw new TypeError(`paymentPlugin: method type "${CARD_TO_CARD_TYPE}" is reserved.`);
    if (types.has(descriptor.type)) throw new TypeError(`paymentPlugin: duplicate method type "${descriptor.type}".`);
    types.add(descriptor.type);
  }

  const connectionTestUrl = options.connectionTest?.url;

  if (options.connectionTest && !(typeof connectionTestUrl === "string" && URL.canParse(connectionTestUrl) && /^https?:$/.test(new URL(connectionTestUrl).protocol))) {
    throw new TypeError("paymentPlugin: connectionTest.url must be an absolute http or https URL.");
  }

  const attemptTtlMs = options.attemptTtlMs ?? DEFAULT_ATTEMPT_TTL_MS;
  const overdueDeliveryMs = options.overdueDeliveryMs ?? DEFAULT_OVERDUE_DELIVERY_MS;

  if (!(attemptTtlMs > 0)) throw new TypeError("paymentPlugin: attemptTtlMs must be positive.");
  if (!(overdueDeliveryMs > 0)) throw new TypeError("paymentPlugin: overdueDeliveryMs must be positive.");

  const roundingStep = options.roundingStep ?? money(1, "IRT");

  if (!(roundingStep.amount > 0)) throw new TypeError("paymentPlugin: roundingStep must be positive.");

  return Object.freeze({
    sealPublicKey,
    serviceToken,
    ownerCollection,
    isAdmin,
    methodTypes: [...methodTypes],
    cardToCardEnabled: options.cardToCard?.enabled === true,
    connectionTestUrl,
    receiptUploadCollection: options.receiptUploadCollection,
    roundingStep: money(roundingStep.amount, roundingStep.unit),
    blockWhileVerifying: options.blockWhileVerifying === true,
    attemptTtlMs,
    overdueDeliveryMs,
    events: { ...options.events },
    redispatchSchedule: toSchedule(options.schedules?.redispatchEvents),
    reviewOverdueSchedule: toSchedule(options.schedules?.reviewOverdue),
    logger: (options.logger ?? rootLogger).child({ module: "payment.payload" }),
  });
}
