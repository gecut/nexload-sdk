import type { DatabaseAdapter, Payload } from "payload";

import type { AfterCommitLogger } from "./registry.js";
import type { TransactionId, TransactionState } from "./transactions.js";

import { logSafe, runSafe, scheduleImmediate } from "./callback-runner.js";
import { getInstance, setInstance } from "./registry.js";
import {
  assertNotAborted,
  createTransactions,
  isThenable,
} from "./transactions.js";
import { trackNewUsers, trackWrites } from "./write-records.js";

/**
 * Wraps the transaction and write methods of `db` and makes `payload` accept callbacks. Does nothing when `payload` is
 * already installed on `db`, so the first caller gives the logger. A payload that is initialized again has a new adapter
 * and gets a new installation.
 */
export function installAfterCommit(
  payload: Payload,
  db: DatabaseAdapter,
  log: AfterCommitLogger,
): void {
  if (getInstance(payload)?.db === db) {
    return;
  }

  const transactions = createTransactions(db);
  const writes = trackWrites(db, transactions);
  trackNewUsers(payload);

  const originalCommit = db.commitTransaction.bind(db);
  const originalRollback = db.rollbackTransaction.bind(db);

  const drop = (state: TransactionState): void => {
    state.outcome = "rolledBack";
    state.callbacks.clear();
  };

  /** Sends the one COMMIT of a transaction and records in `state` whether the database kept its data. */
  const commitOnce = async (
    id: TransactionId,
    state: TransactionState,
  ): Promise<void> => {
    if (state.callbacks.size > 0 || state.written) {
      try {
        await assertNotAborted(db, id);
      } catch (err) {
        const callbacks = state.callbacks.size;
        drop(state);

        // Without a callback nothing is dropped here. One that is registered later gives its own warning.
        if (callbacks > 0) {
          logSafe(
            log,
            "warn",
            {
              event: "payload-hooks.after_commit.transaction_aborted",
              callbacks,
              err,
            },
            "Transaction was aborted, so its after-commit callbacks were dropped",
          );
        }
      }
    }

    try {
      await originalCommit(id);
    } catch (error) {
      drop(state);
      throw error;
    }

    if (state.outcome === "committing") {
      state.outcome = "committed";
    }
  };

  const flush = async (
    id: TransactionId,
    state: TransactionState,
  ): Promise<void> => {
    // A callback that registers another one during the loop adds it to the same Map, so the loop reaches it.
    for (const [key, fn] of state.callbacks) {
      state.started.add(key);
      await runSafe(log, key, fn);
    }

    // In the same turn as the end of the loop: a registration after it must not reach a Map that nobody reads.
    transactions.end(id);
  };

  db.commitTransaction = async (incomingId) => {
    const id = await incomingId;
    const state = id ? transactions.live(id) : undefined;

    if (state?.committed) {
      // Another caller already commits this transaction. This one does not wait for the callbacks, because it can be
      // one of them.
      return state.committed;
    }

    if (!state || state.outcome !== "open") {
      return originalCommit(id);
    }

    state.outcome = "committing";
    state.committed = commitOnce(id, state);

    try {
      await state.committed;
    } catch (error) {
      transactions.end(id);
      throw error;
    }

    await flush(id, state);
  };

  db.rollbackTransaction = async (incomingId) => {
    // Before the first `await`, so that the caller forgets it too: a flow that rolls back itself starts clean.
    if (incomingId && !isThenable(incomingId)) {
      writes.forget(transactions.live(incomingId));
    }

    const id = await incomingId;
    const state = id ? transactions.live(id) : undefined;

    if (state?.outcome === "committing") {
      // The commit came first and decides. Its session can still be open while the transaction is probed, and a
      // rollback at that point would undo data whose commit is then reported as a success.
      return;
    }

    if (state?.outcome !== "open") {
      return originalRollback(id);
    }

    drop(state);

    try {
      await originalRollback(id);
    } finally {
      transactions.end(id);
    }
  };

  if (typeof db.destroy === "function") {
    const originalDestroy = db.destroy.bind(db);
    db.destroy = async () => {
      transactions.clear();

      return originalDestroy();
    };
  }

  setInstance(payload, {
    db,
    register(req, key, fn) {
      const write = writes.lastWrite(req);
      const txId = req.transactionID;

      /** Queues the callback in `state`, the transaction of its data, or runs it when it has nothing to wait for. */
      const store = (state: TransactionState | undefined): void => {
        if (state?.outcome === "rolledBack") {
          logSafe(
            log,
            "warn",
            {
              event: "payload-hooks.after_commit.callback_dropped",
              key,
              reason: "rolled_back",
            },
            "After-commit callback dropped because its transaction rolled back",
          );

          return;
        }

        if (state) {
          if (!state.started.has(key)) {
            state.callbacks.set(key, fn);
          }

          return;
        }

        if (!write.known && write.state?.outcome === "rolledBack") {
          logSafe(
            log,
            "warn",
            { event: "payload-hooks.after_commit.callback_unverified", key },
            "After-commit callback runs, but its request last wrote in a transaction that rolled back",
          );
        }

        scheduleImmediate(log, key, fn);
      };

      if (write.known) {
        // The write decides and not the ID of the request, which can belong to a sibling document by now. Only a
        // transaction that this flow began itself is about something newer than the write.
        const isLost = write.state?.outcome === "rolledBack";
        const begun = write.begun?.id === txId ? write.begun : undefined;
        const state = isLost ? write.state : (begun ?? write.state);
        store(state && transactions.deciding(state));

        return;
      }

      // A write under an ended ID runs outside any transaction, like a write without an ID.
      const storeById = (id: TransactionId | null | undefined): void => {
        store(id ? transactions.live(id) : undefined);
      };

      if (isThenable(txId)) {
        txId.then(storeById, () => {});
      } else {
        storeById(txId);
      }
    },
  });
}
