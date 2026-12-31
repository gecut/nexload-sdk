import type { PayloadRequest } from "payload";

import type { CMSOperationHandlers } from "@nexload-sdk/payload-operations/server";

import type { paymentContract } from "../../contract/index.js";

import { isPaymentError } from "../../core/errors.js";
import { attachAuthority, type AttachAuthorityInput } from "./attach-authority.js";
import { beginVerify, type BeginVerifyInput } from "./begin-verify.js";
import { claimTasks } from "./claim-tasks.js";
import { failAttempt } from "./fail-attempt.js";
import { listMethods } from "./list-methods.js";
import { listStuckAttempts } from "./list-stuck-attempts.js";
import { recordVerification, type RecordVerificationInput } from "./record-verification.js";
import { reportTask, type ReportTaskInput } from "./report-task.js";
import { startAttempt, type StartAttemptInput, type StartAttemptOptions } from "./start-attempt.js";
import { type CardToCardOptions, submitCardToCard, type SubmitCardToCardInput } from "./submit-card-to-card.js";
import { withdrawCardToCard } from "./withdraw-card-to-card.js";

type PaymentOperations = typeof paymentContract;
type AnyHandler = (context: {
  errors: Record<string, (options?: { cause?: unknown }) => Error>;
  input: never;
  req: PayloadRequest;
}) => Promise<unknown>;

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

/** Handlers for `paymentContract`. */
export function createOperationHandlers(options: StartAttemptOptions & CardToCardOptions): CMSOperationHandlers<PaymentOperations> {
  return {
    payment: {
      listMethods: withPaymentErrors(({ req, input }) => listMethods(req, input as { invoiceId: string; ownerId: string }, options)),
      startAttempt: withPaymentErrors(({ req, input }) => startAttempt(req, input as StartAttemptInput, options)),
      attachAuthority: withPaymentErrors(({ req, input }) => attachAuthority(req, input as AttachAuthorityInput, options)),
      failAttempt: withPaymentErrors(({ req, input }) => failAttempt(req, input as { attemptId: string; code: string })),
      beginVerify: withPaymentErrors(({ req, input }) => beginVerify(req, input as BeginVerifyInput, options)),
      recordVerification: withPaymentErrors(({ req, input }) => recordVerification(req, input as RecordVerificationInput, options)),
      submitCardToCard: withPaymentErrors(({ req, input }) => submitCardToCard(req, input as SubmitCardToCardInput, options)),
      withdrawCardToCard: withPaymentErrors(({ req, input }) => withdrawCardToCard(req, input as { attemptId: string; ownerId: string }, options)),
      listStuckAttempts: withPaymentErrors(({ req, input }) => listStuckAttempts(req, input as { limit: number }, options)),
      claimTasks: withPaymentErrors(({ req, input }) => claimTasks(req, input as { limit: number; leaseMs: number }, options)),
      reportTask: withPaymentErrors(({ req, input }) => reportTask(req, input as ReportTaskInput, options)),
    },
  } as unknown as CMSOperationHandlers<PaymentOperations>;
}
