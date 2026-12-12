import type { CMSOperationHandlers } from "@nexload-sdk/payload-operations/server";

import type { paymentContract } from "../../contract/index.js";

import { isPaymentError, PaymentError } from "../../core/errors.js";

type PaymentOperations = typeof paymentContract;
type AnyHandler = (context: { errors: Record<string, (options?: { cause?: unknown }) => Error> }) => Promise<unknown>;

/**
 * Maps a thrown `PaymentError` to the operation's defined error of the same code, so API receives
 * a typed error instead of a 500. Codes the operation does not declare stay internal errors.
 */
function withPaymentErrors<H extends AnyHandler>(handler: H): H {
  return (async (context) => {
    try {
      return await handler(context);
    } catch (error) {
      // Translate and rethrow; payload-operations logs internal failures once.
      if (isPaymentError(error)) {
        const factory = context.errors[error.code];

        if (factory) throw factory({ cause: error });
      }
      throw error;
    }
  }) as H;
}

const notImplemented: AnyHandler = () => Promise.reject(new PaymentError("INVALID_TRANSITION"));

/** Handlers for `paymentContract`. Operations land in later tasks; until then each refuses with `INVALID_TRANSITION`. */
export function createOperationHandlers(): CMSOperationHandlers<PaymentOperations> {
  const stub = withPaymentErrors(notImplemented);

  return {
    payment: {
      listMethods: stub,
      startAttempt: stub,
      attachAuthority: stub,
      failAttempt: stub,
      beginVerify: stub,
      recordVerification: stub,
      submitCardToCard: stub,
      withdrawCardToCard: stub,
      listStuckAttempts: stub,
      claimTasks: stub,
      reportTask: stub,
    },
  } as unknown as CMSOperationHandlers<PaymentOperations>;
}
