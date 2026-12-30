import type { DatabaseAdapter } from "payload";

import type { AfterCommitCallback } from "./registry.js";

export type TransactionId = string | number;

export function isThenable(
  value: unknown,
): value is PromiseLike<TransactionId | null | undefined> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as PromiseLike<unknown>).then === "function"
  );
}

export type TransactionState = {
  readonly id: TransactionId;
  outcome: "open" | "committing" | "committed" | "rolledBack";
  /** The one COMMIT of this ID. It settles before the callbacks run, so a callback can wait for it. */
  committed?: Promise<void>;
  /** True when a recorded write is part of it. Its flow can register a callback after the commit. */
  written: boolean;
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
  /**
   * The state of the transaction that a write with this ID is part of. Undefined when the adapter runs the write outside
   * any transaction, which it does from the moment that a COMMIT or ROLLBACK is sent.
   */
  joined(id: TransactionId): TransactionState | undefined;
  /**
   * The state that decides about a callback for data that was written in `state`. Undefined when the data is saved and
   * the callbacks of that transaction have run.
   */
  deciding(state: TransactionState): TransactionState | undefined;
  end(id: TransactionId): void;
  /** Drops the callbacks that wait. A transaction that is ending keeps its state until it has ended. */
  clear(): void;
}

export function createTransactions(db: DatabaseAdapter): Transactions {
  const states = new Map<TransactionId, TransactionState>();

  const live = (id: TransactionId): TransactionState | undefined => {
    const known = states.get(id);

    if (known) {
      return known;
    }

    if (db.sessions && !db.sessions[id]) {
      return undefined;
    }

    const state: TransactionState = {
      id,
      outcome: "open",
      written: false,
      callbacks: new Map(),
      started: new Set(),
    };
    states.set(id, state);

    return state;
  };

  return {
    live,
    joined(id) {
      return db.sessions && !db.sessions[id] ? undefined : live(id);
    },
    deciding(state) {
      if (state.outcome === "rolledBack") {
        return state;
      }

      // `clear` removes the state of an open transaction, which then gets a new one.
      return state.outcome === "open" ? live(state.id) : states.get(state.id);
    },
    end(id) {
      // A flow can remember the state for longer than the transaction lives.
      states.get(id)?.callbacks.clear();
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
