import type { PayloadRequest } from "payload";

import { MESSAGES_SLUG } from "../collections/messages.js";

type Table = Record<string, unknown>;

type DrizzleDb = {
  insert(table: Table): {
    values(row: Record<string, unknown>): {
      onConflictDoNothing(options: { target: unknown }): { returning(fields: { id: unknown }): Promise<{ id: string | number }[]> };
    };
  };
};

/** The parts of Payload's SQL (drizzle) adapters that the insert relies on. Shared by db-postgres and db-sqlite. */
type DrizzleAdapter = {
  drizzle: DrizzleDb;
  /** Payload reads from the primary database, not from a replica, for a while after this time. */
  lastWriteTimestamp?: number;
  sessions?: Record<string | number, { db?: DrizzleDb } | undefined>;
  tables: Record<string, Table>;
  tableNameMap: Map<string, string>;
};

function drizzleAdapter(req: PayloadRequest): DrizzleAdapter {
  const db = req.payload.db as unknown as Partial<DrizzleAdapter>;

  if (!db.drizzle || !db.tables || !db.tableNameMap) {
    throw new TypeError("An idempotency key requires a SQL database adapter (@payloadcms/db-postgres or @payloadcms/db-sqlite).");
  }

  return db as DrizzleAdapter;
}

function messagesTable(adapter: DrizzleAdapter): Table {
  const name = adapter.tableNameMap.get(MESSAGES_SLUG.replaceAll("-", "_"));
  const table = name === undefined ? undefined : adapter.tables[name];

  if (!table?.idempotencyKey) throw new TypeError(`enqueueSms: "${MESSAGES_SLUG}" has no column for the idempotency key.`);

  return table;
}

/** The id of the message with this key. Read through the database adapter: a hook or a filter of the host must not hide it. */
async function findByKey(req: PayloadRequest, idempotencyKey: string): Promise<string | number | undefined> {
  const found = (await req.payload.db.findOne({ collection: MESSAGES_SLUG as never, where: { idempotencyKey: { equals: idempotencyKey } }, req })) as { id: string | number } | null;

  return found?.id;
}

/**
 * Inserts a message unless one with its key exists, on the request's transaction when there is one. A conflict is not an
 * error for the database, so the transaction stays usable. Payload's create cannot do that. No hooks run, Payload neither
 * validates the row nor fills in field defaults, and columns that `row` leaves out get the default of the table.
 */
export async function insertOnce(req: PayloadRequest, row: Record<string, unknown> & { idempotencyKey: string }): Promise<{ id: string | number; created: boolean }> {
  const adapter = drizzleAdapter(req);
  const table = messagesTable(adapter);
  // Without adapter transactions, Payload leaves a promise of null here.
  const transactionId = await req.transactionID;
  const db = adapter.sessions?.[transactionId ?? ""]?.db ?? adapter.drizzle;
  // As Payload's create sets them. The default of a Postgres table is the start of the transaction, which can be long ago.
  const now = new Date().toISOString();
  const values = { ...row, createdAt: now, updatedAt: now };

  // The row with the key can be deleted between the insert and the read. The second insert then stores this message.
  for (let attempt = 0; attempt < 2; attempt++) {
    const [inserted] = await db.insert(table).values(values).onConflictDoNothing({ target: table.idempotencyKey }).returning({ id: table.id });

    // Also after a conflict: a replica may not have the other row yet.
    adapter.lastWriteTimestamp = Date.now();

    if (inserted) return { id: inserted.id, created: true };

    const id = await findByKey(req, row.idempotencyKey);

    if (id !== undefined) return { id, created: false };
  }

  throw new Error("enqueueSms: another message has the idempotency key, but it was not found.");
}
