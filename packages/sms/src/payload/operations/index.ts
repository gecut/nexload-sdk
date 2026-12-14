import type { PayloadRequest } from "payload";

import type { CMSOperationHandlers } from "@nexload-sdk/payload-operations/server";

import type { smsContract } from "../../contract/index.js";
import type { AnySmsTemplates } from "../../core/templates.js";

import { isSmsError } from "../../core/errors.js";
import { claimMessages } from "./claim-messages.js";
import { getActiveProvider } from "./get-active-provider.js";
import { recordImmediate, type RecordImmediateInput } from "./record-immediate.js";
import { reportMessage, type ReportMessageInput, type ReportMessageOptions } from "./report-message.js";

type SmsOperations = typeof smsContract;
type AnyHandler = (context: {
  errors: Record<string, (options?: { cause?: unknown }) => Error>;
  input: never;
  req: PayloadRequest;
}) => Promise<unknown>;

/**
 * Maps a thrown `SmsError` to the operation's defined error of the same code, so API receives
 * a typed error instead of a 500. Codes the operation does not declare stay internal errors.
 */
function withSmsErrors<H extends AnyHandler>(handler: H): H {
  return (async (context) => {
    try {
      return await handler(context);
    } catch (error) {
      // Translate and rethrow; payload-operations logs internal failures once.
      if (isSmsError(error)) {
        const factory = context.errors[error.code];

        if (factory) throw factory({ cause: error });
      }
      throw error;
    }
  }) as H;
}

/** What the handlers need from the resolved plugin options (declared here so operations never import the plugin layer). */
export type OperationOptions = ReportMessageOptions & { templates: AnySmsTemplates };

/** Handlers for `smsContract`. */
export function createOperationHandlers(options: OperationOptions): CMSOperationHandlers<SmsOperations> {
  return {
    sms: {
      claimMessages: withSmsErrors(({ req, input }) => claimMessages(req, input as { limit: number; leaseMs: number }, options)),
      reportMessage: withSmsErrors(({ req, input }) => reportMessage(req, input as ReportMessageInput, options)),
      getActiveProvider: withSmsErrors(({ req }) => getActiveProvider(req)),
      recordImmediate: withSmsErrors(({ req, input }) => recordImmediate(req, input as RecordImmediateInput, options)),
    },
  } as unknown as CMSOperationHandlers<SmsOperations>;
}
