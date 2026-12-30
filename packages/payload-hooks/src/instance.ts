import type { DatabaseAdapter, Payload } from "payload";

import type { AfterCommitCallback, AfterCommitLogger } from "./registry.js";

import { runSafe, scheduleImmediate } from "./callback-runner.js";
import { getInstance, setInstance } from "./registry.js";

type TransactionId = string | number;

type FlushingState = {
  callbacks: Map<string, AfterCommitCallback>;
  started: Set<string>;
};

function isThenable(
  value: unknown,
): value is PromiseLike<TransactionId | null | undefined> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as PromiseLike<unknown>).then === "function"
  );
}

/**
 * Wraps the transaction methods of `db` and makes `payload` accept callbacks. Does nothing when `payload` is already
 * installed on `db`, so the first caller gives the logger. A payload that is initialized again has a new adapter and
 * gets a new installation.
 */
export function installAfterCommit(
  payload: Payload,
  db: DatabaseAdapter,
  log: AfterCommitLogger,
): void {
  if (getInstance(payload)?.db === db) {
    return;
  }

  const pending = new Map<TransactionId, Map<string, AfterCommitCallback>>();
  const flushing = new Map<TransactionId, FlushingState>();

  const originalCommit = db.commitTransaction.bind(db);
  const originalRollback = db.rollbackTransaction.bind(db);

  db.commitTransaction = async (id) => {
    const txId = await id;

    // Keep the pending queue reachable while the adapter commits, so
    // registrations made during an in-flight COMMIT join it.
    try {
      await originalCommit(txId);
    } catch (error) {
      pending.delete(txId);
      throw error;
    }

    const callbacks = pending.get(txId);
    pending.delete(txId);

    if (callbacks) {
      const flushState: FlushingState = {
        callbacks,
        started: new Set(),
      };
      flushing.set(txId, flushState);
      try {
        for (const [key, fn] of callbacks) {
          flushState.started.add(key);
          await runSafe(log, key, fn);
        }
      } finally {
        flushing.delete(txId);
      }
    }
  };

  db.rollbackTransaction = async (id) => {
    const txId = await id;
    pending.delete(txId);

    return originalRollback(txId);
  };

  if (typeof db.destroy === "function") {
    const originalDestroy = db.destroy.bind(db);
    db.destroy = async () => {
      pending.clear();
      for (const flushState of flushing.values()) {
        flushState.callbacks.clear();
      }
      flushing.clear();

      return originalDestroy();
    };
  }

  setInstance(payload, {
    db,
    register(req, key, fn) {
      const store = (resolvedId: TransactionId | null | undefined): void => {
        if (!resolvedId) {
          scheduleImmediate(log, key, fn);

          return;
        }

        const activeFlush = flushing.get(resolvedId);

        if (activeFlush) {
          if (!activeFlush.started.has(key)) {
            activeFlush.callbacks.set(key, fn);
          }

          return;
        }

        let txCallbacks = pending.get(resolvedId);

        if (!txCallbacks) {
          txCallbacks = new Map();
          pending.set(resolvedId, txCallbacks);
        }
        txCallbacks.set(key, fn);
      };

      const txId = req.transactionID;

      if (!txId) {
        scheduleImmediate(log, key, fn);

        return;
      }

      if (isThenable(txId)) {
        txId.then(store, () => {});

        return;
      }

      store(txId);
    },
  });
}
