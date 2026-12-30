import type { PayloadRequest } from "payload";

import { hasEnded } from "./transactions.js";

const ERROR_PREFIX = "[payload-hooks] withTransaction:";
const ENDED_EARLY_ERROR = `${ERROR_PREFIX} the transaction ended before the work finished`;
const ENDED_ERROR = `${ERROR_PREFIX} the transaction of the request has already ended, so use a new request`;

/**
 * Runs `work` in the transaction of `req` and opens one when there is none. The call that opened the transaction waits
 * for the calls that joined it, then commits, and rolls back when `work` throws. Rejects when the data was not saved,
 * also when `work` caught the error that ended the transaction. A joined call also rejects when something else committed
 * the transaction before `work` finished.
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

  // The helper opens, checks and commits the transaction. It does not check the transaction of a joined call.
  return helper.withTransaction(req, async () => {
    const id = await req.transactionID;

    if (!id) {
      return work();
    }

    if (hasEnded(db, id)) {
      // The writes of `work` would run outside any transaction.
      throw new Error(ENDED_ERROR);
    }

    const result = await work();

    // A nested operation that fails rolls the transaction back, also when `work` catches its error.
    if (hasEnded(db, id)) {
      throw new Error(ENDED_EARLY_ERROR);
    }

    return result;
  });
}
