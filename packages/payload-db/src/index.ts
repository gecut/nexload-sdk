import { commitTransaction, type FlattenedField, initTransaction, killTransaction, type PayloadRequest, type Where } from "payload";
import toSnakeCase from "to-snake-case";

type Condition = unknown;

type DrizzleDb = {
  update(table: unknown): {
    set(values: Record<string, unknown>): {
      where(condition: Condition): { returning(fields: Record<string, unknown>): Promise<unknown[]> };
    };
  };
};

/** The parts of Payload's SQL (drizzle) adapters that these helpers rely on. Shared by db-postgres and db-sqlite. */
type DrizzleAdapter = {
  drizzle: DrizzleDb;
  sessions?: Record<string | number, { db?: DrizzleDb } | undefined>;
  tables: Record<string, Record<string, unknown>>;
  tableNameMap: Map<string, string>;
  operators: {
    and(...conditions: Condition[]): Condition;
    equals(column: unknown, value: unknown): Condition;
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
  const { sessions } = drizzleAdapter(req);
  // Without adapter transactions, Payload leaves a promise of null here.
  const transactionId = await req.transactionID;
  const assertOpen = (): void => {
    if (!sessions?.[transactionId ?? ""]?.db) throw new TypeError("holdRow needs an open transaction (req.transactionID).");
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

/**
 * Claims a leased row: sets `status = 'claimed'` and `claimedAt = now` where `id` matches and the
 * row is `queued`, or `claimed` with `claimedAt` before `leaseCutoff` (the holder's lease ran out).
 * Returns whether this caller won the claim. `updatedAt` is left as it is.
 */
export async function claimLease(req: PayloadRequest, collection: string, id: string | number, now: Date, leaseCutoff: Date): Promise<boolean> {
  const target = await resolveTarget(req, collection);
  const { adapter, db, table } = target;
  const statusColumn = columnOf(target, collection, "status");
  const claimedAtColumn = columnOf(target, collection, "claimedAt");
  const { and, equals, less_than: lessThan, or } = adapter.operators;
  const rows = await db
    .update(table)
    .set({ status: "claimed", claimedAt: now.toISOString() })
    .where(
      and(
        equals(table.id, id),
        or(equals(statusColumn, "queued"), and(equals(statusColumn, "claimed"), lessThan(claimedAtColumn, leaseCutoff.toISOString()))),
      ),
    )
    .returning({ id: table.id });

  return rows.length > 0;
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

/**
 * Runs `work` on the request's transaction, opening one when there is none. A transaction this
 * call opened is committed when `work` resolves and rolled back when it throws; a joined one is
 * left to its owner.
 */
export async function withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T> {
  const ownsTransaction = await initTransaction(req);

  try {
    const result = await work();

    if (ownsTransaction) await commitTransaction(req);

    return result;
  } catch (error) {
    // Roll back; the caller handles and logs the error.
    if (ownsTransaction) await killTransaction(req);
    throw error;
  }
}
