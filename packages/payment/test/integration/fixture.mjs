import { generateKeyPairSync, randomBytes } from "node:crypto";
import path from "node:path";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, getPayload, handleEndpoints } from "payload";

import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import { mockDescriptor, paymentContract } from "../../dist/index.js";
import { paymentPlugin } from "../../dist/payload/index.js";

export const isPostgres = process.env.NEXLOAD_TEST_DB === "postgres";

/** A write that waits longer than this has a deadlock in the test: the transaction that it waits for waits for it. */
const BUSY_TIMEOUT_MS = 10_000;

/**
 * Makes each write of a SQLite adapter wait until the open write transaction ends, in the order of the calls. SQLite
 * has one writer at a time. libsql gives each transaction a new connection without a `busy_timeout`, so the second of
 * two writers fails at once instead, and a race between them would only test that.
 */
function serialWrites(database) {
  let last = Promise.resolve();

  /** Resolves when no other write runs, to the function that lets the next one go. */
  async function turn() {
    const before = last;
    const ended = Promise.withResolvers();
    const waited = new AbortController();

    last = before.then(() => ended.promise);
    await Promise.race([
      before,
      sleep(BUSY_TIMEOUT_MS, undefined, { signal: waited.signal }).then(
        () => Promise.reject(new Error("A write waited too long for another transaction")),
        () => {},
      ),
    ])
      .catch((error) => {
        // The next one waits for this one no longer.
        ended.resolve();
        throw error;
      })
      .finally(() => waited.abort());

    return ended.resolve;
  }

  function patch(client) {
    const { execute, transaction } = client;

    client.execute = async (...args) => {
      const sql = typeof args[0] === "string" ? args[0] : args[0].sql;

      if (/^\s*(select|pragma)\b/i.test(sql)) return execute.apply(client, args);

      const next = await turn();

      return execute.apply(client, args).finally(next);
    };
    client.transaction = async (...args) => {
      const next = await turn();
      const tx = await transaction.apply(client, args).catch((error) => {
        next();
        throw error;
      });
      const { commit, rollback } = tx;

      // A commit that fails is followed by a rollback.
      tx.commit = () => commit.call(tx).then(next);
      tx.rollback = () => rollback.call(tx).finally(next);

      return tx;
    };
  }

  return {
    ...database,
    init: (args) => {
      const db = database.init(args);
      const { connect } = db;

      db.connect = async function (options) {
        await connect.call(this, options);
        patch(this.client);
      };

      return db;
    },
  };
}

export const OPERATIONS_BASE_PATH = "/api/operations";

/**
 * The database of one boot: a SQLite file in `dir`, or, when `NEXLOAD_TEST_DB` is `postgres`, a new schema in the
 * database of `PAYMENT_POSTGRES_URL`. There is no fallback, so a run on Postgres never passes on SQLite.
 * `transactions: false` turns transactions off, which the plugin refuses. `isSerial` makes the writes of SQLite wait for
 * each other; on Postgres they wait for the rows anyway. `onQuery` gets the text of each statement.
 */
function testDatabase({ dir, transactions, isSerial, onQuery }) {
  const logger = onQuery ? { logQuery: onQuery } : undefined;

  // Read again: a test sets it in its own process.
  if (process.env.NEXLOAD_TEST_DB !== "postgres") {
    const database = sqliteAdapter({
      client: { url: `file:${path.join(dir, "db.sqlite")}` },
      logger,
      ...(transactions ? { transactionOptions: {} } : {}),
    });

    return isSerial ? serialWrites(database) : database;
  }

  return postgresAdapter({
    pool: { connectionString: postgresUrl() },
    logger,
    schemaName: `payment_${randomBytes(6).toString("hex")}`,
    ...(transactions ? {} : { transactionOptions: false }),
  });
}

function postgresUrl() {
  const url = process.env.PAYMENT_POSTGRES_URL;

  if (!url) throw new Error("PAYMENT_POSTGRES_URL is not set");

  return url;
}

/** Drops the schema of a Postgres boot. The pool stays usable after the adapter has ended. */
async function dropSchema({ pool, schemaName }) {
  // A transaction that a test left open blocks the drop: fail instead of waiting for it.
  if (pool) await pool.query(`SET lock_timeout = '10s'; DROP SCHEMA "${schemaName}" CASCADE`);
}

async function destroyPayload(payload) {
  await payload.destroy();
  await dropSchema(payload.db);
}

/**
 * Boots Payload on the test database with the payment plugin, an `users` auth collection
 * (admins carry `roles: ["admin"]`), one owner and one admin, and an operations client
 * that calls the plugin's endpoints in process. `collections` adds host collections;
 * `pluginOptions` overrides payment plugin options. `transactions: false` turns the transactions of the
 * adapter off. `isSerial` is for races: SQLite then lets a write wait instead of failing it as busy.
 * `onInit` is the one of the host config, and `disableOnInit` starts Payload without any, as its scripts do.
 * `disableDBConnect` starts it without a database and gives only `payload`.
 * `onQuery` is called with the text of each SQL statement. `destroy` ends Payload and removes what the boot made on Postgres; the caller removes `dir`.
 */
export async function createPaymentTestPayload({
  dir,
  events,
  methodTypes = [mockDescriptor],
  plugins = [],
  transactions = true,
  isSerial = false,
  onQuery,
  collections = [],
  pluginOptions = {},
  onInit,
  disableOnInit = false,
  disableDBConnect = false,
}) {
  const keys = generateKeyPairSync("x25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const serviceToken = randomBytes(32).toString("base64url");
  const log = createTestLogger({ level: "debug" });
  const database = testDatabase({ dir, transactions, isSerial, onQuery });
  let db;

  const config = await buildConfig({
    secret: "x".repeat(32),
    typescript: { autoGenerate: false },
    db: { ...database, init: (args) => (db = database.init(args)) },
    onInit,
    collections: [
      {
        slug: "users",
        auth: true,
        fields: [
          { name: "roles", type: "select", hasMany: true, options: ["admin", "customer"] },
        ],
      },
      ...collections,
    ],
    plugins: [
      ...plugins,
      paymentPlugin({
        sealPublicKey: keys.publicKey,
        serviceToken,
        ownerCollection: "users",
        isAdmin: (req) => Boolean(req.user?.roles?.includes("admin")),
        methodTypes,
        cardToCard: { enabled: true },
        events,
        logger: log.logger,
        ...pluginOptions,
      }),
    ],
  });

  // The schema push prints a spinner whose first characters are not ASCII. When the test runner reads them in one
  // piece with a test result, it takes them for the next result and fails the file. A plain line between them prevents
  // that. The runner sends a result before the next immediate, so the line comes after it.
  await setImmediate();
  process.stdout.write("Booting the payment fixture\n");

  const payload = await getPayload({ config, disableOnInit, disableDBConnect, key: `payment-${randomBytes(6).toString("hex")}` }).catch(async (error) => {
    // The caller gets no payload to end.
    if (db) {
      await db.destroy();
      await dropSchema(db);
    }
    throw error;
  });

  if (disableDBConnect) return { payload };

  const owner = await createUser(payload, "owner@example.com", ["customer"]);
  const admin = await createUser(payload, "admin@example.com", ["admin"]);

  const client = createOperationsClient({
    baseURL: "http://localhost:3000",
    basePath: OPERATIONS_BASE_PATH,
    operations: paymentContract,
    fetch: (url, init) => callEndpoint(payload, url, init),
  });

  return { payload, keys, serviceToken, owner, admin, client, logs: log.entries, destroy: () => destroyPayload(payload) };
}

/** Whether a write on this boot can run in a transaction. */
export async function usesTransactions(payload) {
  const id = await payload.db.beginTransaction();

  if (id) await payload.db.rollbackTransaction(id);

  return Boolean(id);
}

/** An operations client authenticated with the service token on every call, as API holds it. */
export function createServiceClient(payload, serviceToken) {
  return createOperationsClient({
    baseURL: "http://localhost:3000",
    basePath: OPERATIONS_BASE_PATH,
    operations: paymentContract,
    baseInit: { headers: { Authorization: `Bearer ${serviceToken}` } },
    fetch: (url, init) => callEndpoint(payload, url, init),
  });
}

export async function createUser(payload, email, roles) {
  const doc = await payload.create({
    collection: "users",
    data: { email, password: "secret-password-123", roles },
  });

  return { ...doc, collection: "users" };
}

/** Answers a fetch call through Payload's own router, as a host does. */
export async function callEndpoint(payload, url, init) {
  return handleEndpoints({ config: payload.config, request: new Request(url, init) });
}
