import type { PayloadRequest } from "payload";

import type { CMSOperationHandlers } from "@nexload-sdk/payload-operations/server";

import type { smsContract } from "../../contract/index.js";
import type { ResolvedSmsOptions } from "../options.js";

import { isSmsError } from "../../core/errors.js";
import { getActiveProvider } from "./get-active-provider.js";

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

const notImplemented = (): Promise<never> => Promise.reject(new Error("not implemented until Task 10"));

/** Handlers for `smsContract`. Task 10 adds the other three. */
export function createOperationHandlers(_options: ResolvedSmsOptions): CMSOperationHandlers<SmsOperations> {
  return {
    sms: {
      claimMessages: notImplemented,
      reportMessage: notImplemented,
      getActiveProvider: withSmsErrors(({ req }) => getActiveProvider(req)),
      recordImmediate: notImplemented,
    },
  } as unknown as CMSOperationHandlers<SmsOperations>;
}
