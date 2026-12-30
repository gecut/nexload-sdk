import assert from "node:assert/strict";
import process from "node:process";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { commitTransaction, killTransaction } from "payload";

import {
  createOrder,
  openTransaction,
  runCases,
  runSQL,
  storedTitles,
} from "./cases.mjs";

const databaseURL = process.env.PAYLOAD_HOOKS_POSTGRES_URL;
const DROPPED = "payload-hooks.after_commit.callback_dropped";
const ABORTED = "payload-hooks.after_commit.transaction_aborted";

test("Postgres integration", { skip: !databaseURL }, async (t) => {
  const schemaName = `payload_hooks_${Date.now()}`;

  await runCases(t, {
    dialect: "postgres",
    createDb: ({ transactions }) =>
      postgresAdapter({
        pool: { connectionString: databaseURL },
        schemaName,
        ...(!transactions && { transactionOptions: false }),
      }),
    dropDb: (payload) =>
      payload.db.pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`),
    extraCases,
  });
});

async function extraCases({ entries, payload, ran, steps, t }) {
  await t.test("a swallowed SQL error drops the callbacks", async () => {
    const { id, req } = await openTransaction(payload);
    await createOrder(payload, { title: "swallowed", status: "new" }, req);
    await assert.rejects(runSQL(payload, "select * from missing_table", id));
    ran.length = 0;
    entries.length = 0;

    await commitTransaction(req);
    await setImmediate();

    assert.deepEqual(await storedTitles(payload, "swallowed"), []);
    assert.deepEqual(ran, []);
    assert.deepEqual(
      entries.map(({ callbacks, event }) => ({ callbacks, event })),
      [{ callbacks: 1, event: ABORTED }],
    );
  });

  await t.test(
    "a callback registered after another flow committed the aborted transaction is dropped",
    async () => {
      const title = "committed-by-another";
      ran.length = 0;
      entries.length = 0;
      let key;
      steps.afterWrite = async ({ id, req }) => {
        key = `order:${id}`;
        await assert.rejects(
          runSQL(payload, "select * from missing_table", req.transactionID),
        );
        await commitTransaction(req);
      };

      try {
        await createOrder(payload, { title, status: "new" });
      } finally {
        delete steps.afterWrite;
      }
      await setImmediate();

      assert.deepEqual(await storedTitles(payload, title), []);
      assert.deepEqual(ran, []);
      assert.deepEqual(
        entries.map(({ event, key }) => ({ event, key })),
        [{ event: DROPPED, key }],
      );
    },
  );

  await t.test(
    "a bulk edit that breaks a unique index runs nothing",
    async () => {
      for (const title of ["bulk-1", "bulk-2"]) {
        await createOrder(payload, { title, status: "old" });
      }
      ran.length = 0;

      const { errors } = await payload.update({
        collection: "orders",
        data: { code: "same", status: "new" },
        where: { title: { in: ["bulk-1", "bulk-2"] } },
      });
      await setImmediate();

      assert.ok(errors.length > 0);
      const { docs } = await payload.find({
        collection: "orders",
        sort: "id",
        where: { title: { in: ["bulk-1", "bulk-2"] } },
      });
      assert.deepEqual(
        docs.map(({ code, status }) => ({ code, status })),
        [
          { code: null, status: "old" },
          { code: null, status: "old" },
        ],
      );
      assert.deepEqual(ran, []);
    },
  );

  await t.test(
    "concurrent transactions run only their own callbacks",
    async () => {
      const first = await openTransaction(payload);
      const second = await openTransaction(payload);
      const [kept] = await Promise.all([
        createOrder(payload, { title: "kept", status: "new" }, first.req),
        createOrder(payload, { title: "undone", status: "new" }, second.req),
      ]);
      ran.length = 0;

      await Promise.all([
        commitTransaction(first.req),
        killTransaction(second.req),
      ]);
      await setImmediate();

      assert.deepEqual(ran, [`${kept.id}:new`]);
      assert.deepEqual(await storedTitles(payload, "kept", "undone"), ["kept"]);
    },
  );
}
