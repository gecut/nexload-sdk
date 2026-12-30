import type { FlattenedField, PayloadRequest, Where } from "payload";

import toSnakeCase from "to-snake-case";

import { openSession, withTransaction } from "./transaction.js";

export { TransactionEndedError, withTransaction } from "./transaction.js";

type Condition = unknown;

/** The ids that a SELECT finds. `for` locks its rows; only Postgres has it. */
type IdQuery = { for(strength: "no key update", options: { skipLocked: true }): unknown };

type DrizzleDb = {
  select(fields: Record<string, unknown>): { from(table: unknown): { where(condition: Condition): IdQuery } };
  update(table: unknown): {
    set(values: Record<string, unknown>): {
      where(condition: Condition): { returning(fields: { id: unknown }): Promise<{ id: string | number }[]> };
    };
  };
};

/** The parts of Payload's SQL (drizzle) adapters that these helpers rely on. Shared by db-postgres and db-sqlite. */
type DrizzleAdapter = {
  /** `postgres` or `sqlite`. */
  name: string;
  /** Payload reads from the primary database, not from a replica, for a while after this time. */
  lastWriteTimestamp?: number;
  drizzle: DrizzleDb;
  sessions?: Record<string | number, { db?: DrizzleDb } | undefined>;
  tables: Record<string, Record<string, unknown>>;
  tableNameMap: Map<string, string>;
  operators: {
    and(...conditions: Condition[]): Condition;
    equals(column: unknown, value: unknown): Condition;
    in(column: unknown, values: unknown): Condition;
    isNull(column: unknown): Condition;
    less_than(column: unknown, value: unknown): Condition;
    or(...conditions: Condition[]): Condition;
  };
};

function drizzleAdapter(req: PayloadRequest): DrizzleAdapter {
  const db = req.payload.db as unknown as Partial<DrizzleAdapter>;

  if (!db.drizzle || !db.tables || !db.tableNameMap || !db.operators) {
    throw new TypeError("This operation requires a SQL database adapter (@payloadcms/db-postgres or @payloadcms/db-sqlite).");
  }

  return db as DrizzleAdapter;
}

type Table = Record<string, unknown>;
type Target = { adapter: DrizzleAdapter; db: DrizzleDb; table: Table };

function tableOf(req: PayloadRequest, collection: string): Table {
  const adapter = drizzleAdapter(req);
  const tableName = adapter.tableNameMap.get(toSnakeCase(collection));
  const table = tableName === undefined ? undefined : adapter.tables[tableName];

  if (!table) throw new TypeError(`transition: no table for collection "${collection}".`);

  return table;
}

/** The collection's table and the database handle of the request's transaction (or the pool when there is none). */
async function resolveTarget(req: PayloadRequest, collection: string): Promise<Target> {
  const table = tableOf(req, collection);
  const adapter = drizzleAdapter(req);
  const transactionId = req.transactionID === undefined ? undefined : await req.transactionID;
  const db = (transactionId === undefined ? undefined : adapter.sessions?.[transactionId]?.db) ?? adapter.drizzle;

  return { adapter, db, table };
}

function noColumn(collection: string, field: string): TypeError {
  return new TypeError(`transition: no column "${field}" on "${collection}".`);
}

/** The table column for `field`; throws for a field the collection does not store as one column. */
function columnOf(target: Target, collection: string, field: string): unknown {
  const column = target.table[field];

  if (column === undefined) throw noColumn(collection, field);

  return column;
}

/** The path of the field that is stored under the column key `key`, through named groups and tabs. */
function findPath(fields: readonly FlattenedField[], key: string): string[] | undefined {
  for (const field of fields) {
    if (field.name === key) return [key];
    if ((field.type !== "group" && field.type !== "tab") || !key.startsWith(`${field.name}_`)) continue;

    const rest = findPath(field.flattenedFields, key.slice(field.name.length + 1));

    if (rest) return [field.name, ...rest];
  }

  return undefined;
}

/**
 * The path of the field with the column key `key`. Throws for anything the collection does not store as one column of
 * its table, because Payload ignores an unknown key and still reports the row as updated.
 */
function fieldPath(req: PayloadRequest, collection: string, key: string): string[] {
  const path = tableOf(req, collection)[key] === undefined ? undefined : findPath(req.payload.collections[collection]?.config.flattenedFields ?? [], key);

  if (!path) throw noColumn(collection, key);

  return path;
}

/** `value` at `path` in a new object: `(["delivery", "status"], "sent")` gives `{ delivery: { status: "sent" } }`. */
function nest(path: readonly string[], value: string): Record<string, unknown> {
  return path.reduceRight<unknown>((inner, name) => ({ [name]: inner }), value) as Record<string, unknown>;
}

/**
 * Applies `data` to the row that has this `id` and meets every condition, as one conditional update on the request's
 * transaction (or the pool when there is none). Returns whether a row changed.
 */
async function updateWhere(req: PayloadRequest, collection: string, id: string | number, conditions: Where[], data: Record<string, unknown>): Promise<boolean> {
  const doc: unknown = await req.payload.db.updateOne({
    collection: collection as never,
    // The id is a condition: Payload updates by a separate `id` without applying `where`.
    where: { and: [{ id: { equals: id } }, ...conditions] },
    // Payload sets `updatedAt` on every update; null leaves it alone.
    data: { updatedAt: null, ...data },
    req,
    options: { atomic: true },
  });

  return doc !== null;
}

/** The condition that `field` holds one of `values`. */
function holdsOneOf(req: PayloadRequest, collection: string, field: string, values: readonly string[]): Where {
  return { [fieldPath(req, collection, field).join(".")]: { in: [...values] } };
}

/**
 * Atomically sets the column `field` to `to` where `id` matches and the column currently holds one
 * of `from`. Returns whether a row changed. Runs on the request's transaction when there is one.
 * `field` is the column key: a group field's `status` is `<group>_status`. `updatedAt` is left as it is.
 */
export async function claimField(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  field: string,
  from: readonly string[],
  to: string,
): Promise<boolean> {
  return updateWhere(req, collection, id, [holdsOneOf(req, collection, field, from)], nest(fieldPath(req, collection, field), to));
}

/**
 * Holds a row for the rest of the request's transaction: a conditional write (it touches
 * `updatedAt`) where `id` matches and the status is one of `statuses`. A concurrent holder waits
 * until this transaction ends, then re-checks the status, so reads after the hold see every change
 * committed before it. Returns whether the row was held (false: missing or in another status).
 * Throws a `TypeError` when the request has no open transaction (none was started, it has ended, or
 * the adapter runs without transactions), because the write would release at once and hold nothing.
 * To only bump `updatedAt`, use `touchRow`.
 */
export async function holdRow(req: PayloadRequest, collection: string, id: string | number, statuses: readonly string[]): Promise<boolean> {
  drizzleAdapter(req);

  // Without adapter transactions, Payload leaves a promise of null here.
  const transactionId = await req.transactionID;
  const assertOpen = (): void => {
    if (!openSession(req, transactionId ?? "")?.db) throw new TypeError("holdRow needs an open transaction (req.transactionID).");
  };

  assertOpen();

  const held = await touchRow(req, collection, id, statuses);

  // Parallel work on the same request can end the transaction before or during the update, and then nothing is held.
  assertOpen();

  return held;
}

/**
 * Bumps `updatedAt` where `id` matches and the status is one of `statuses`, as one conditional
 * update. Needs no transaction and holds nothing once the statement ends. Returns whether a row
 * changed (false: missing or in another status).
 */
export async function touchRow(req: PayloadRequest, collection: string, id: string | number, statuses: readonly string[]): Promise<boolean> {
  return updateWhere(req, collection, id, [holdsOneOf(req, collection, "status", statuses)], nest(fieldPath(req, collection, "updatedAt"), new Date().toISOString()));
}

/** A row as the caller read it: its id, and the counter field when the claim counts. */
type LeaseRow = { id: string | number } & Record<string, unknown>;

/** The value of the counter in `row`. Null stands for a counter that is not set. */
function readCounter(row: LeaseRow, counter: string): number | null {
  const value = row[counter] ?? null;

  if (value !== null && !Number.isFinite(value)) throw new TypeError(`claimLeases: "${counter}" of a row is not a number.`);

  return value as number | null;
}

/** The ids of `rows` by the value of their counter, each id once. Without a counter all ids are in one group. */
function groupByCounter(rows: readonly LeaseRow[], counter: string | undefined): Map<number | null, (string | number)[]> {
  const groups = new Map<number | null, (string | number)[]>();

  for (const row of new Map(rows.map((entry) => [String(entry.id), entry])).values()) {
    const value = counter === undefined ? null : readCounter(row, counter);
    const group = groups.get(value);

    if (group) group.push(row.id);
    else groups.set(value, [row.id]);
  }

  return groups;
}

/** Throws unless `counter` is a number field at the top level, because a row holds the value of no other field under its key. */
function assertCounter(req: PayloadRequest, collection: string, counter: string): void {
  const fields = req.payload.collections[collection]?.config.flattenedFields ?? [];

  if (!fields.some((field) => field.name === counter && field.type === "number")) {
    throw new TypeError(`claimLeases: "${counter}" is not a top-level number field of "${collection}".`);
  }
}

/** Claims `rows` as `claimLeases` does. Returns the ids of the updated rows as strings, in the spelling of the database. */
async function claimRows(
  req: PayloadRequest,
  collection: string,
  rows: readonly LeaseRow[],
  now: Date,
  leaseCutoff: Date,
  counter?: string,
): Promise<Set<string>> {
  const target = await resolveTarget(req, collection);
  const { adapter, db, table } = target;
  const { and, equals, in: isIn, isNull, less_than: lessThan, or } = adapter.operators;
  const status = columnOf(target, collection, "status");
  const claimable = or(
    equals(status, "queued"),
    and(equals(status, "claimed"), lessThan(columnOf(target, collection, "claimedAt"), leaseCutoff.toISOString())),
  );
  const claimed = { status: "claimed", claimedAt: now.toISOString() };

  if (counter !== undefined) assertCounter(req, collection, counter);

  const counterColumn = counter === undefined ? undefined : columnOf(target, collection, counter);
  const won = new Set<string>();

  for (const [value, ids] of groupByCounter(rows, counter)) {
    const conditions = [isIn(table.id, ids), claimable];

    if (counterColumn !== undefined) conditions.push(value === null ? isNull(counterColumn) : equals(counterColumn, value));

    const condition = and(...conditions);
    // The lock of the update itself: a transaction that only refers to the row, by a foreign key, does not block it.
    const free = adapter.name === "postgres"
      ? isIn(table.id, db.select({ id: table.id }).from(table).where(condition).for("no key update", { skipLocked: true }))
      : condition;
    const updated = await db
      .update(table)
      .set(counter === undefined ? claimed : { ...claimed, [counter]: (value ?? 0) + 1 })
      .where(free)
      .returning({ id: table.id });

    if (updated.length > 0) adapter.lastWriteTimestamp = Date.now();
    for (const { id } of updated) won.add(String(id));
  }

  return won;
}

/**
 * Claims leased rows: sets `status = 'claimed'` and `claimedAt = now` on each row that is `queued`, or `claimed` with
 * `claimedAt` before `leaseCutoff` (the holder's lease ran out). Returns the ids that this caller won, in the order of
 * `rows` and each once. Pass the ids as Payload returned them. `updatedAt` is left as it is.
 *
 * `counter` names a top-level number field that each claim raises by one, from the value in `rows`; null and a missing
 * value count as 0. A row whose counter has changed since the caller read it is not claimed.
 *
 * Runs on the request's transaction when there is one. All rows with the same counter value take one statement. When a
 * later statement fails without a transaction, the call rejects and the rows already claimed wait for their lease to run
 * out. On Postgres a row that another transaction holds is skipped at once, so workers never wait for each other; the
 * next pass finds the row again.
 */
export async function claimLeases(
  req: PayloadRequest,
  collection: string,
  rows: readonly LeaseRow[],
  now: Date,
  leaseCutoff: Date,
  options: { counter?: string } = {},
): Promise<(string | number)[]> {
  const won = await claimRows(req, collection, rows, now, leaseCutoff, options.counter);

  // `delete` keeps the first of several rows with one id.
  return rows.map((row) => row.id).filter((id) => won.delete(String(id)));
}

/**
 * Claims one leased row, as `claimLeases` does without a counter. Returns whether this caller won the claim. On
 * Postgres it returns `false` at once for a row that another transaction holds; the next pass finds the row again.
 */
export async function claimLease(req: PayloadRequest, collection: string, id: string | number, now: Date, leaseCutoff: Date): Promise<boolean> {
  return (await claimRows(req, collection, [{ id }], now, leaseCutoff)).size > 0;
}

/**
 * Sets the column `field` to `value` where `id` matches and the field is still empty (and, when
 * `statuses` is given, the status is one of them), as one conditional update. Returns whether a row
 * changed, so exactly one caller wins a once-only marker or ownership claim. An empty string counts
 * as set. Runs on the request's transaction when there is one. Dates are passed as ISO strings.
 * `updatedAt` is left as it is.
 */
export async function claimUnset(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  field: string,
  value: string,
  statuses?: readonly string[],
): Promise<boolean> {
  const path = fieldPath(req, collection, field);
  const conditions: Where[] = [{ [path.join(".")]: { exists: false } }];

  if (statuses !== undefined) conditions.push(holdsOneOf(req, collection, "status", statuses));

  return updateWhere(req, collection, id, conditions, nest(path, value));
}

/**
 * Ends a lease: moves a `claimed` row to `data.status` and applies the rest of `data`, as one
 * conditional update that also requires `claimedAt` to equal the lease the caller holds. Returns the
 * updated document, or `null` when the row is no longer claimed under that lease (it ran out and
 * another worker claimed it, or it moved on). Joins the request's transaction or opens its own.
 * The status update runs before the Payload update and without hooks, so collection hooks see the new `status`
 * in `originalDoc`. Without adapter transactions (`transactionOptions: false`) the status update
 * and the data update are two commits.
 */
export async function endLease<S extends string, TDoc = Record<string, unknown>>(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  claimedAt: string,
  data: { status: S } & Record<string, unknown>,
): Promise<TDoc | null> {
  return withTransaction(req, async () => {
    const held: Where[] = [
      holdsOneOf(req, collection, "status", ["claimed"]),
      { [fieldPath(req, collection, "claimedAt").join(".")]: { equals: claimedAt } },
    ];

    if (!(await updateWhere(req, collection, id, held, { status: data.status }))) return null;

    return (await req.payload.update({ collection: collection as never, id, data, req, overrideAccess: true, depth: 0 })) as TDoc;
  });
}

/**
 * Moves a document from one of the `from` statuses to `data.status` and applies the rest of `data`,
 * as one conditional update. Returns the updated document, or `null` when the status had already
 * moved (another request won the race). Joins the request's transaction or opens its own.
 * The status update runs before the Payload update and without hooks, so collection hooks see the new `status`
 * in `originalDoc`. Without adapter transactions (`transactionOptions: false`) the status update
 * and the data update are two commits.
 */
export async function transition<S extends string, TDoc = Record<string, unknown>>(
  req: PayloadRequest,
  collection: string,
  id: string | number,
  from: S | readonly S[],
  data: { status: S } & Record<string, unknown>,
): Promise<TDoc | null> {
  const fromList: readonly S[] = typeof from === "string" ? [from] : from;

  return withTransaction(req, async () => {
    const claimed = await claimField(req, collection, id, "status", fromList, data.status);
    const doc = claimed
      ? await req.payload.update({ collection: collection as never, id, data, req, overrideAccess: true, depth: 0 })
      : null;

    return doc as TDoc | null;
  });
}
