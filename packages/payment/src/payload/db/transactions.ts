import type { Payload, PayloadRequest } from "payload";

import { withTransaction as runInTransaction } from "@nexload-sdk/payload-db";

/** What a host changes to get transactions, by the name that the adapter has in Payload. */
const SETTINGS = {
  postgres: "Remove `transactionOptions: false` from postgresAdapter.",
  sqlite: "Add `transactionOptions: {}` to sqliteAdapter.",
} as const;

const OTHER_ADAPTER = "Use postgresAdapter or sqliteAdapter.";

function noTransactions(adapter: string): TypeError {
  const setting = adapter === "postgres" || adapter === "sqlite" ? SETTINGS[adapter] : OTHER_ADAPTER;

  return new TypeError(`paymentPlugin: the database adapter "${adapter}" runs without transactions, and a payment is several writes that must be stored together. ${setting}`);
}

/**
 * Throws unless the database adapter can run the engine. Payload calls it at init, after the connection. Only a real
 * `beginTransaction` tells: an adapter without transactions resolves it to null, whatever the reason (the option of the
 * host, or MongoDB without a replica set). A Payload that was started with `disableDBConnect` is not checked:
 * `beginTransaction` of the SQL adapters waits for the connection, so it would never answer.
 */
export async function assertTransactions({ db }: Payload): Promise<void> {
  // With a replica set it has transactions, but the conditional updates of the engine need a SQL adapter.
  if (db.name === "mongoose") throw new TypeError(`paymentPlugin: the database adapter "mongoose" is not supported. ${OTHER_ADAPTER}`);

  // Only `connect` of the SQL adapters sets it.
  if (!(db as { drizzle?: unknown }).drizzle) return;

  const id = await db.beginTransaction();

  if (!id) throw noTransactions(db.name);

  await db.rollbackTransaction(id);
}

/** Throws unless the request has a transaction. It covers a Payload that was started with `disableOnInit` or without a connection, which `assertTransactions` does not see. */
export async function assertInTransaction(req: PayloadRequest): Promise<void> {
  // Without transactions, Payload leaves a promise of null here.
  if (!(await req.transactionID)) throw noTransactions(req.payload.db.name);
}

/** `withTransaction` of `payload-db`, which also refuses to run `work` without a transaction. */
export function withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  return runInTransaction(req, async () => {
    await assertInTransaction(req);

    return work();
  });
}
