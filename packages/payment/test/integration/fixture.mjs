import { generateKeyPairSync, randomBytes } from "node:crypto";
import path from "node:path";
import { setImmediate } from "node:timers/promises";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, createPayloadRequest, getPayload } from "payload";

import { createOperationsClient } from "@nexload-sdk/payload-operations/client";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import { mockDescriptor, paymentContract } from "../../dist/index.js";
import { paymentPlugin } from "../../dist/payload/index.js";

const OPERATIONS_BASE_PATH = "/api/operations";

/**
 * The database of one boot: a SQLite file in `dir`, or, when `NEXLOAD_TEST_DB` is `postgres`, a new schema in the
 * database of `PAYMENT_POSTGRES_URL`. There is no fallback, so a run on Postgres never passes on SQLite.
 * `transactions` counts only for SQLite: Postgres always runs with them, as in production.
 */
function testDatabase({ dir, transactions }) {
  if (process.env.NEXLOAD_TEST_DB !== "postgres") {
    return sqliteAdapter({
      client: { url: `file:${path.join(dir, "db.sqlite")}` },
      // libsql applies busy_timeout only to its first connection; concurrent transactions get SQLITE_BUSY.
      ...(transactions ? { transactionOptions: {} } : {}),
    });
  }

  return postgresAdapter({
    pool: { connectionString: postgresUrl() },
    schemaName: `payment_${randomBytes(6).toString("hex")}`,
  });
}

function postgresUrl() {
  const url = process.env.PAYMENT_POSTGRES_URL;

  if (!url) throw new Error("PAYMENT_POSTGRES_URL is not set");

  return url;
}

/** Ends Payload, then drops the schema of a Postgres boot. The pool stays usable after `payload.destroy()`. */
async function destroyPayload(payload) {
  const { pool, schemaName } = payload.db;

  await payload.destroy();

  // A transaction that a test left open blocks the drop: fail instead of waiting for it.
  if (pool) await pool.query(`SET lock_timeout = '10s'; DROP SCHEMA "${schemaName}" CASCADE`);
}

/**
 * Boots Payload on the test database with the payment plugin, an `users` auth collection
 * (admins carry `roles: ["admin"]`), one owner and one admin, and an operations client
 * that calls the plugin's endpoints in process. `collections` adds host collections;
 * `pluginOptions` overrides payment plugin options. `transactions: false` runs SQLite without
 * transactions, so concurrent writes interleave instead of failing as busy; Postgres ignores it.
 * `destroy` ends Payload and removes what the boot made on Postgres; the caller removes `dir`.
 */
export async function createPaymentTestPayload({
  dir,
  events,
  methodTypes = [mockDescriptor],
  plugins = [],
  transactions = true,
  collections = [],
  pluginOptions = {},
}) {
  const keys = generateKeyPairSync("x25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const serviceToken = randomBytes(32).toString("base64url");
  const log = createTestLogger({ level: "debug" });

  const config = await buildConfig({
    secret: "x".repeat(32),
    typescript: { autoGenerate: false },
    db: testDatabase({ dir, transactions }),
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

  const payload = await getPayload({ config, key: `payment-${randomBytes(6).toString("hex")}` });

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

/** Routes a fetch call to the matching Payload endpoint (mounted under `/api`). */
async function callEndpoint(payload, url, init) {
  const request = new Request(url, init);
  const pathname = new URL(request.url).pathname.replace(/^\/api/, "");
  const endpoint = payload.config.endpoints.find(
    (candidate) => candidate.method === request.method.toLowerCase() && candidate.path === pathname,
  );

  if (!endpoint) return new Response("Not Found", { status: 404 });

  const req = await createPayloadRequest({ config: payload.config, request });

  return endpoint.handler(req);
}
