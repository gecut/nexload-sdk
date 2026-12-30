import type { DatabaseAdapter } from "payload";

import type { AfterCommitCallback } from "./registry.js";

export type TransactionId = string | number;

export type TransactionState = {
  outcome: "open" | "committing" | "committed" | "rolledBack";
  /** The one COMMIT of this ID. It settles before the callbacks run, so a callback can wait for it. */
  committed?: Promise<void>;
  callbacks: Map<string, AfterCommitCallback>;
  /** Keys whose callback has started. */
  started: Set<string>;
};

/** One state for each live transaction. A state goes away when its transaction ends, so nothing here grows with time. */
export interface Transactions {
  /**
   * The state of a live transaction, created on first use. Undefined when the ID has ended. An adapter without
   * `sessions` does not tell which IDs are open, so there each ID without a state counts as a new one.
   */
  live(id: TransactionId): TransactionState | undefined;
  end(id: TransactionId): void;
  /** Drops the callbacks that wait. A transaction that is ending keeps its state until it has ended. */
  clear(): void;
}

export function createTransactions(db: DatabaseAdapter): Transactions {
  const states = new Map<TransactionId, TransactionState>();

  return {
    live(id) {
      const known = states.get(id);

      if (known) {
        return known;
      }

      if (db.sessions && !db.sessions[id]) {
        return undefined;
      }

      const state: TransactionState = {
        outcome: "open",
        callbacks: new Map(),
        started: new Set(),
      };
      states.set(id, state);

      return state;
    },
    end(id) {
      states.delete(id);
    },
    clear() {
      for (const [id, state] of states) {
        state.callbacks.clear();

        if (state.outcome === "open") {
          states.delete(id);
        }
      }
    },
  };
}

type Executor = { execute?: (statement: string) => Promise<unknown> };

/**
 * Rejects when Postgres has aborted the transaction. Resolves without a query on every other adapter.
 *
 * Postgres answers COMMIT on an aborted transaction with ROLLBACK and without an error, so the commit alone does not
 * tell. Any statement does.
 */
export async function assertNotAborted(
  db: DatabaseAdapter,
  id: TransactionId,
): Promise<void> {
  if (db.name !== "postgres") {
    return;
  }

  const transaction = db.sessions?.[id]?.db as Executor | undefined;

  if (typeof transaction?.execute === "function") {
    await transaction.execute("select 1");
  }
}
