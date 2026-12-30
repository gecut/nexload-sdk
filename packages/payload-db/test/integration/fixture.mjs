import { randomBytes } from "node:crypto";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setImmediate } from "node:timers/promises";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, createLocalReq, getPayload } from "payload";

export const JOBS = "kit-jobs";
export const OWNERS = "kit-owners";

// `buildConfig` changes the collections that it gets, so every boot builds its own.
const collections = () => [
  { slug: OWNERS, fields: [{ name: "name", type: "text" }] },
  {
    slug: JOBS,
    fields: [
      { name: "status", type: "select", options: ["queued", "claimed", "sent", "failed"], defaultValue: "queued" },
      { name: "claimedAt", type: "date" },
      { name: "claims", type: "number", defaultValue: 0 },
      { name: "note", type: "text" },
      { name: "tags", type: "text", hasMany: true },
      { name: "owner", type: "relationship", relationTo: OWNERS },
      {
        name: "delivery",
        type: "group",
        fields: [{ name: "status", type: "select", options: ["pending", "queued", "delivered"], defaultValue: "pending" }],
      },
      { name: "items", type: "array", fields: [{ name: "name", type: "text" }] },
      { name: "total", type: "number", defaultValue: 0 },
      // Every way to store a field under a longer column key.
      { type: "tabs", tabs: [{ name: "shipping", fields: [{ name: "state", type: "text" }] }, { label: "Plain", fields: [{ name: "plain", type: "text" }] }] },
      { name: "billing", type: "group", fields: [{ name: "card", type: "group", fields: [{ name: "state", type: "text" }] }] },
      // Its name begins with the key of the group before it.
      { name: "billing_card", type: "group", fields: [{ name: "mark", type: "text" }] },
      // Not stored in the table of the collection.
      { name: "title", type: "text", localized: true },
      { name: "related", type: "relationship", relationTo: [OWNERS, JOBS] },
    ],
  },
];

/**
 * The database of one boot: a SQLite file in `dir`, or, when `NEXLOAD_TEST_DB` is `postgres`, a new schema in the
 * database of `PAYLOAD_DB_POSTGRES_URL`. There is no fallback, so a run on Postgres never passes on SQLite.
 * Transactions are off by default on SQLite and on by default on Postgres.
 */
function testDatabase({ dir, transactions }) {
  if (!onPostgres()) {
    return sqliteAdapter({
      client: { url: `file:${path.join(dir, "db.sqlite")}` },
      ...(transactions ? { transactionOptions: {} } : {}),
    });
  }

  return postgresAdapter({
    pool: { connectionString: postgresUrl() },
    schemaName: `payload_db_${randomBytes(6).toString("hex")}`,
    ...(transactions ? {} : { transactionOptions: false }),
  });
}

export function onPostgres() {
  return process.env.NEXLOAD_TEST_DB === "postgres";
}

function postgresUrl() {
  const url = process.env.PAYLOAD_DB_POSTGRES_URL;

  if (!url) throw new Error("PAYLOAD_DB_POSTGRES_URL is not set");

  return url;
}

/** Ends Payload, then drops the schema of a Postgres boot. The pool stays usable after `payload.destroy()`. */
async function destroyPayload(payload) {
  const { pool, schemaName } = payload.db;

  await payload.destroy();

  // A transaction that a test left open blocks the drop: fail instead of waiting for it.
  if (pool) await pool.query(`SET lock_timeout = '10s'; DROP SCHEMA "${schemaName}" CASCADE`);
}

// Payload pushes one schema once per process. A file that boots twice needs it in both databases.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

/** Boots Payload on the test database with a jobs and an owners collection. `transactions: false` turns them off. */
export async function setup({ transactions = true } = {}) {
  // Only the SQLite file needs a folder.
  const dir = onPostgres() ? undefined : await mkdtemp(path.join(tmpdir(), "payload-db-"));
  const config = await buildConfig({
    secret: "x".repeat(32),
    typescript: { autoGenerate: false },
    db: testDatabase({ dir, transactions }),
    collections: collections(),
    localization: { locales: ["en", "fa"], defaultLocale: "en" },
  });

  // The schema push prints a spinner whose first characters are not ASCII. When the test runner reads them in one
  // piece with a test result, it takes them for the next result and fails the file. A plain line between them prevents
  // that. The runner sends a result before the next immediate, so the line comes after it.
  await setImmediate();
  process.stdout.write("Booting the payload-db fixture\n");

  const payload = await getPayload({ config, key: `payload-db-${randomBytes(6).toString("hex")}` });

  return {
    payload,
    req: () => createLocalReq({}, payload),
    create: (data = {}) => payload.create({ collection: JOBS, data, depth: 0 }),
    read: (id) => payload.findByID({ collection: JOBS, id, depth: 0 }),
    async destroy() {
      await destroyPayload(payload);
      if (dir) await rm(dir, { recursive: true, force: true });
    },
  };
}

/** Whether a write on this boot can run in a transaction. */
export async function usesTransactions(payload) {
  const id = await payload.db.beginTransaction();

  if (id) await payload.db.rollbackTransaction(id);

  return Boolean(id);
}

/** Imports the built package from a second folder, as when two packages each have their own bundled copy. */
export async function importCopy(name) {
  const root = new URL("../../", import.meta.url);
  // The name of the process, because the runner starts the files at the same time.
  const copy = new URL(`node_modules/.cache/copies/${name}-${process.pid}/`, root);

  await cp(new URL("dist", root), new URL("dist", copy), { recursive: true });
  await cp(new URL("package.json", root), new URL("package.json", copy));

  try {
    return await import(new URL("dist/index.js", copy));
  } finally {
    await rm(copy, { recursive: true, force: true });
  }
}
