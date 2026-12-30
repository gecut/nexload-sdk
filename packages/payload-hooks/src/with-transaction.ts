import type { PayloadRequest } from "payload";

import { assertNotAborted, hasEnded } from "./transactions.js";

const ERROR_PREFIX = "[payload-hooks] withTransaction:";
const ROLLED_BACK_ERROR = `${ERROR_PREFIX} the transaction was rolled back before the work finished`;
const ENDED_ERROR = `${ERROR_PREFIX} the transaction of the request has already ended, so use a new request`;

/**
 * Runs `work` in the transaction of `req` and opens one when there is none. The call that opened the transaction commits
 * it after `work` and rolls it back when `work` throws. Rejects when the data was not saved, also when `work` caught the
 * error that ended the transaction.
 *
 * Calls that run at the same time each need their own request. Without adapter transactions it only runs `work`.
 */
export async function withTransaction<T>(
  req: PayloadRequest,
  work: () => Promise<T>,
): Promise<T> {
  // Loaded here because it loads Payload, which the rest of this package does not need.
  const helper = await import("@nexload-sdk/payload-db");
  const { db } = req.payload;
  // In the same turn as the helper decides whether it opens a transaction.
  const isJoined = Boolean(req.transactionID);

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
      throw new Error(ROLLED_BACK_ERROR);
    }

    if (!isJoined) {
      try {
        await assertNotAborted(db, id);
      } catch (cause) {
        throw new Error(ROLLED_BACK_ERROR, { cause });
      }
    }

    return result;
  });
}
