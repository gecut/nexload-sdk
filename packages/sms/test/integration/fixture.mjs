import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setImmediate } from "node:timers/promises";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, createLocalReq, createPayloadRequest, getPayload } from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { createOperationsClient } from "@nexload-sdk/payload-operations/client";

import { isSmsError, smsContract } from "../../dist/index.js";
import { enqueueSms, smsPlugin } from "../../dist/payload/index.js";

import { providerTypes, templates } from "./templates.mjs";

const OPERATIONS_BASE_PATH = "/api/operations";

/**
 * The database of one boot: a SQLite file in `dir`, or, when `NEXLOAD_TEST_DB` is `postgres`, a new schema in the
 * database of `SMS_POSTGRES_URL`. There is no fallback, so a run on Postgres never passes on SQLite.
 * `transactions` counts only for SQLite: Postgres always runs with them, as in production.
 */
function testDatabase({ dir, transactions }) {
  if (!onPostgres()) {
    return sqliteAdapter({
      client: { url: `file:${path.join(dir, "db.sqlite")}` },
      // libsql applies busy_timeout only to its first connection; concurrent transactions get SQLITE_BUSY.
      ...(transactions ? { transactionOptions: {} } : {}),
    });
  }

  return postgresAdapter({
    pool: { connectionString: postgresUrl() },
    schemaName: `sms_${randomBytes(6).toString("hex")}`,
  });
}

function onPostgres() {
  return process.env.NEXLOAD_TEST_DB === "postgres";
}

function postgresUrl() {
  const url = process.env.SMS_POSTGRES_URL;

  if (!url) throw new Error("SMS_POSTGRES_URL is not set");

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
 * Boots Payload on the test database with the sms plugin, a `users` auth collection (admins carry
 * `roles: ["admin"]`), one admin and one customer. `transactions: false` runs SQLite without
 * transactions, so concurrent writes interleave instead of failing as busy; Postgres ignores it.
 */
export async function setup({ transactions = true, pluginOptions = {} } = {}) {
  // Only the SQLite file needs a folder.
  const dir = onPostgres() ? undefined : await mkdtemp(path.join(tmpdir(), "sms-"));
  const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const serviceToken = randomBytes(32).toString("base64url");
  const log = createTestLogger({ level: "debug" });
  const config = await buildConfig({
    secret: "x".repeat(32),
    typescript: { autoGenerate: false },
    db: testDatabase({ dir, transactions }),
    collections: [{ slug: "users", auth: true, fields: [{ name: "roles", type: "select", hasMany: true, options: ["admin", "customer"] }] }],
    plugins: [
      smsPlugin({
        sealPublicKey: keys.publicKey,
        serviceToken,
        isAdmin: (req) => Boolean(req.user?.roles?.includes("admin")),
        providerTypes,
        templates,
        logger: log.logger,
        ...pluginOptions,
      }),
    ],
  });

  // The schema push prints a spinner whose first characters are not ASCII. When the test runner reads them in one
  // piece with a test result, it takes them for the next result and fails the file. A plain line between them prevents
  // that. The runner sends a result before the next immediate, so the line comes after it.
  await setImmediate();
  process.stdout.write("Booting the sms fixture\n");

  const payload = await getPayload({ config, key: `sms-${randomBytes(6).toString("hex")}` });
  const admin = await createUser(payload, "admin@example.com", ["admin"]);
  const customer = await createUser(payload, "customer@example.com", ["customer"]);
  let seq = 0;

  const h = {
    payload, keys, serviceToken, admin, customer, logs: log.entries, logger: log.logger,
    client: serviceClient(payload, serviceToken),
    anonymous: createOperationsClient({ baseURL: "http://localhost:3000", basePath: OPERATIONS_BASE_PATH, operations: smsContract, fetch: (url, init) => callEndpoint(payload, url, init) }),
    req: () => createLocalReq({}, payload),
    find: (collection, where = {}) => payload.find({ collection, where, depth: 0, limit: 0, pagination: false }).then((r) => r.docs),
    message: (id) => payload.findByID({ collection: "sms-messages", id, depth: 0 }),
    /** Creates a provider with sealed credentials (Local API: the hook seals the object). */
    async provider({ type = "mock", isActive = true, apiKey = "mock-secret-key", sender } = {}) {
      seq += 1;

      return payload.create({ collection: "sms-providers", data: { type, title: `${type}-${seq}`, isActive, ...(sender ? { sender } : {}), credentialsInput: { apiKey } }, depth: 0 });
    },
    async enqueue(input) {
      return enqueueSms(await h.req(), input);
    },
    claim: (leaseMs = 60_000, limit = 50) => h.client.sms.claimMessages({ limit, leaseMs }),
    /** Calls a collection endpoint `POST /api/<collection>/:id/<action>` as Payload's REST router would, as `user` (or anonymous). */
    async adminPost(collection, action, id, user, body = {}) {
      const endpoint = payload.collections[collection].config.endpoints.find((e) => e.method === "post" && e.path === `/:id/${action}`);

      assert.ok(endpoint, `no ${action} endpoint on ${collection}`);

      const headers = { "Content-Type": "application/json" };

      if (user) {
        const { token } = await payload.login({ collection: "users", data: { email: user.email, password: "secret-password-123" } });

        headers.Authorization = `JWT ${token}`;
      }

      const request = new Request(`http://localhost:3000/api/${collection}/${id}/${action}`, { method: "POST", headers, body: JSON.stringify(body) });
      const req = await createPayloadRequest({ config: payload.config, request });

      req.routeParams = { id: String(id) };

      const response = await endpoint.handler(req);

      return { status: response.status, body: await response.json() };
    },
    /** Sets raw columns on a row, bypassing hooks (for example to backdate `nextAttemptAt`). */
    async setColumns(collection, id, values) {
      const db = payload.db;
      const table = db.tables[db.tableNameMap.get(collection.replaceAll("-", "_"))];

      await db.drizzle.update(table).set(values).where(db.operators.equals(table.id, id));
    },
    async destroy() {
      await destroyPayload(payload);
      if (dir) await rm(dir, { recursive: true, force: true });
    },
  };

  return h;
}

/** Whether a write on this boot can run in a transaction. */
export async function usesTransactions(payload) {
  const id = await payload.db.beginTransaction();

  if (id) await payload.db.rollbackTransaction(id);

  return Boolean(id);
}

export async function createUser(payload, email, roles) {
  const doc = await payload.create({ collection: "users", data: { email, password: "secret-password-123", roles } });

  return { ...doc, collection: "users" };
}

/** An operations client that sends the service token on every call, as API holds it. */
export function serviceClient(payload, serviceToken) {
  return createOperationsClient({
    baseURL: "http://localhost:3000",
    basePath: OPERATIONS_BASE_PATH,
    operations: smsContract,
    baseInit: { headers: { Authorization: `Bearer ${serviceToken}` } },
    fetch: (url, init) => callEndpoint(payload, url, init),
  });
}

/** Routes a fetch call to the matching Payload endpoint (mounted under `/api`). */
export async function callEndpoint(payload, url, init) {
  const request = new Request(url, init);
  const pathname = new URL(request.url).pathname.replace(/^\/api/, "");
  const endpoint = payload.config.endpoints.find((candidate) => candidate.method === request.method.toLowerCase() && candidate.path === pathname);

  if (!endpoint) return new Response("Not Found", { status: 404 });

  const req = await createPayloadRequest({ config: payload.config, request });

  return endpoint.handler(req);
}

/** Matches an `SmsError` or a defined operation error by code. */
export const smsCode = (code) => (error) => {
  const actual = error?.code ?? error?.cause?.code;

  assert.equal(actual === code || (isSmsError(error) && error.code === code), true, `expected ${code}, got ${error?.name} ${actual} ${error?.message}`);

  return true;
};
