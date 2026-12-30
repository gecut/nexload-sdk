import type { PayloadRequest } from "payload";

import { hasEnded } from "./transactions.js";

const ERROR_PREFIX = "[payload-hooks] withTransaction:";
const ENDED_EARLY_ERROR = `${ERROR_PREFIX} the transaction ended before the work finished`;
const ENDED_ERROR = `${ERROR_PREFIX} the transaction of the request has already ended, so use a new request`;

/**
 * Runs `work` in the transaction of `req` and opens one when there is none. The call that opened the transaction waits
 * for the calls that joined it, then commits, and rolls back when `work` throws. It rejects when the data was not saved,
 * also when `work` caught the error that ended the transaction.
 *
 * A joined call rejects when the transaction ended before its `work` finished. It does not wait for the one that opened
 * the transaction, so it can resolve for data that this one rolls back later.
 *
 * Rejects at once, without running `work`, when the transaction of `req` has already ended, as in an after-commit
 * callback that uses the request of the commit. A callback that is bound to another async context, for example with
 * `AsyncResource.bind`, is not recognised and waits for ever, so use a new request there.
 *
 * Without adapter transactions it only runs `work`.
 */
export async function withTransaction<T>(
  req: PayloadRequest,
  work: () => Promise<T>,
): Promise<T> {
  // Loaded here because it loads Payload, which the rest of this package does not need.
  const helper = await import("@nexload-sdk/payload-db");
  const { db } = req.payload;

  try {
    // The helper opens, checks and commits the transaction. It does not check the transaction of a joined call.
    return await helper.withTransaction(req, async () => {
      const id = await req.transactionID;
      const result = await work();

      // A nested operation that fails rolls the transaction back, also when `work` catches its error.
      if (id && hasEnded(db, id)) {
        throw new Error(ENDED_EARLY_ERROR);
      }

      return result;
    });
  } catch (error) {
    throw error instanceof helper.TransactionEndedError
      ? new Error(ENDED_ERROR)
      : error;
  }
}
