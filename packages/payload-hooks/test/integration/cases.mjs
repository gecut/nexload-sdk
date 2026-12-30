import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  killTransaction,
} from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import {
  flushAfterCommit,
  runAfterCommit,
  transactionValue,
  withTransaction,
} from "../../dist/index.js";
import { createAfterCommitConfig } from "./fixture.mjs";
import { runWithTransactionCases } from "./with-transaction-cases.mjs";
import { runWriteCases } from "./write-cases.mjs";

/** A request that owns an open transaction, and the ID of that transaction. */
export async function openTransaction(payload) {
  const req = await createLocalReq({}, payload);
  await initTransaction(req);

  return { id: req.transactionID, req };
}

export const createOrder = (payload, data, req) =>
  payload.create({ collection: "orders", data, req });

/** The titles of the given orders that the database holds. */
export async function storedTitles(payload, ...titles) {
  const { docs } = await payload.find({
    collection: "orders",
    sort: "id",
    where: { title: { in: titles } },
  });

  return docs.map(({ title }) => title);
}

/** Runs plain SQL, inside the transaction with this ID or outside any. */
export function runSQL(payload, statement, id) {
  const db = id ? payload.db.sessions[id].db : payload.db.drizzle;

  return db.execute ? db.execute(statement) : db.run(statement);
}

/**
 * The cases that hold on every database.
 *
 * `createDb({ transactions })` gives the adapter for `buildConfig`. `extraCases` runs the cases of one database on the
 * same Payload instance, and `dropDb` removes the data before the last instance is destroyed.
 */
export async function runCases(
  t,
  { createDb, dialect, dropDb, extraCases },
) {
  const { entries, logger } = createTestLogger();

  const noTx = await createAfterCommitConfig({
    db: createDb({ transactions: false }),
    logger,
  });
  const noTxPayload = await getPayload({
    key: `payload-hooks-${dialect}-notx-${Date.now()}`,
    config: noTx.config,
  });

  try {
    await t.test("runs immediately without transactions", async () => {
      const created = await noTxPayload.create({
        collection: "orders",
        data: { title: "order-5", status: "direct" },
      });

      await setImmediate();

      assert.deepEqual(noTx.ran, [`${created.id}:direct`]);
    });

    await t.test("withTransaction works without adapter transactions", async () => {
      const req = await createLocalReq({}, noTxPayload);

      const result = await withTransaction(req, async () => {
        await createOrder(noTxPayload, { title: "no-tx", status: "new" }, req);

        return "done";
      });

      assert.equal(result, "done");
      assert.deepEqual(await storedTitles(noTxPayload, "no-tx"), ["no-tx"]);
    });
  } finally {
    await noTxPayload.destroy();
  }

  const { config, ran, steps } = await createAfterCommitConfig({
    db: createDb({ transactions: true }),
    logger,
    failAfterRegister: true,
  });

  const payload = await getPayload({
    key: `payload-hooks-${dialect}-${Date.now()}`,
    config,
  });
  assert.equal(payload.db.name, dialect);

  try {
    await t.test("runs after a committed create", async () => {
      ran.length = 0;

      const created = await payload.create({
        collection: "orders",
        data: { title: "order-1", status: "new" },
      });

      assert.deepEqual(ran, [`${created.id}:new`]);
    });

    await t.test("skips a rolled-back update", async () => {
      const created = await payload.create({
        collection: "orders",
        data: { title: "order-2", status: "ok" },
      });
      ran.length = 0;

      await assert.rejects(
        payload.update({
          collection: "orders",
          id: created.id,
          data: { status: "fail" },
        }),
        /later hook failed/,
      );

      assert.deepEqual(ran, []);

      const stored = await payload.findByID({
        collection: "orders",
        id: created.id,
      });
      assert.equal(stored.status, "ok");
    });

    await t.test("dedupes within one transaction", async () => {
      const created = await payload.create({
        collection: "orders",
        data: { title: "order-3", status: "init" },
      });
      ran.length = 0;

      const req = await createLocalReq({}, payload);
      await initTransaction(req);

      await payload.update({
        collection: "orders",
        id: created.id,
        data: { status: "a" },
        req,
      });
      await payload.update({
        collection: "orders",
        id: created.id,
        data: { status: "b" },
        req,
      });

      assert.deepEqual(ran, []);

      await commitTransaction(req);

      assert.deepEqual(ran, [`${created.id}:b`]);
    });

    await t.test("rollback of a shared transaction drops all", async () => {
      const created = await payload.create({
        collection: "orders",
        data: { title: "order-4", status: "init" },
      });
      ran.length = 0;

      const req = await createLocalReq({}, payload);
      await initTransaction(req);

      await payload.update({
        collection: "orders",
        id: created.id,
        data: { status: "a" },
        req,
      });
      await payload.update({
        collection: "orders",
        id: created.id,
        data: { status: "b" },
        req,
      });

      await killTransaction(req);

      assert.deepEqual(ran, []);
    });

    for (const [first, second] of [
      ["commitTransaction", "rollbackTransaction"],
      ["rollbackTransaction", "commitTransaction"],
    ]) {
      await t.test(
        `a rollback and a commit at the same time agree with the data (${first} first)`,
        async () => {
          const { db } = payload;
          const title = `race-${first}`;
          const { id, req } = await openTransaction(payload);
          await createOrder(payload, { title, status: "new" }, req);
          ran.length = 0;

          await Promise.all([db[first](id), db[second](id)]);
          await setImmediate();

          const rows = await storedTitles(payload, title);
          assert.equal(rows.length, first === "commitTransaction" ? 1 : 0);
          assert.equal(ran.length, rows.length);
        },
      );
    }

    await t.test("a registration with the ID of an ended transaction runs", async () => {
      for (const end of [commitTransaction, killTransaction]) {
        const { id, req } = await openTransaction(payload);
        await end(req);
        ran.length = 0;

        runAfterCommit({ payload, transactionID: id }, "late", () => {
          ran.push("late");
        });
        await setImmediate();

        assert.deepEqual(ran, ["late"]);
      }
    });

    await t.test(
      "a background callback runs after the commit and sees the saved row",
      async () => {
        const title = "background";
        const { req } = await openTransaction(payload);
        await createOrder(payload, { title, status: "new" }, req);
        const seen = [];
        let release;
        const released = new Promise((resolve) => {
          release = resolve;
        });
        runAfterCommit(
          req,
          Symbol("read"),
          async () => {
            seen.push("started");
            await released;
            seen.push(...(await storedTitles(payload, title)));
          },
          { background: true },
        );
        assert.equal(await flushAfterCommit(payload), true);
        assert.deepEqual(seen, []);

        await commitTransaction(req);

        assert.deepEqual(seen, ["started"]);
        release();
        assert.equal(await flushAfterCommit(payload), true);
        assert.deepEqual(seen, ["started", title]);
      },
    );

    await t.test(
      "the requests of one transaction collect into one value and one callback",
      async () => {
        const key = Symbol("batch");
        const sent = [];
        const collect = (req, title) => {
          const titles = transactionValue(req, key, () => []);
          titles.push(title);
          runAfterCommit(req, key, () => {
            sent.push(titles);
          });
        };
        const { id, req } = await openTransaction(payload);
        const other = await createLocalReq({}, payload);
        other.transactionID = id;

        for (const [title, owner] of [
          ["collect-1", req],
          ["collect-2", other],
        ]) {
          await createOrder(payload, { title, status: "new" }, owner);
          collect(owner, title);
        }

        assert.deepEqual(sent, []);
        await commitTransaction(req);

        assert.deepEqual(sent, [["collect-1", "collect-2"]]);
        assert.equal(
          transactionValue(req, key, () => []),
          undefined,
        );
        assert.equal(
          transactionValue({ payload, transactionID: id }, key, () => []),
          undefined,
        );
      },
    );

    await runWriteCases({ entries, payload, ran, steps, t });

    await runWithTransactionCases({ payload, ran, steps, storedTitles, t });

    await extraCases?.({ entries, payload, ran, steps, t });

    // The last cases: the libSQL driver keeps its write lock for a while after a COMMIT that failed.
    const schema = payload.db.schemaName;
    const [parents, children] = ["hooks_parents", "hooks_children"].map(
      (table) => (schema ? `"${schema}".${table}` : table),
    );
    await runSQL(payload, `create table ${parents} (id integer primary key)`);
    await runSQL(
      payload,
      `create table ${children} (parent integer references ${parents} (id) deferrable initially deferred)`,
    );
    /** Writes an order and a row whose missing parent makes the COMMIT fail. */
    const breakCommit = async (title, req) => {
      await createOrder(payload, { title, status: "new" }, req);
      await runSQL(
        payload,
        `insert into ${children} values (1)`,
        req.transactionID,
      );
      ran.length = 0;
    };
    const isForeignKeyError = (error) =>
      /foreign key/i.test(`${error.message} ${error.cause?.message}`);

    await t.test("withTransaction rejects when COMMIT fails", async () => {
      const req = await createLocalReq({}, payload);

      await assert.rejects(
        withTransaction(req, () => breakCommit("with-failed-commit", req)),
        isForeignKeyError,
      );
      await setImmediate();

      assert.deepEqual(ran, []);
      assert.equal(req.transactionID, undefined);
      assert.deepEqual(await storedTitles(payload, "with-failed-commit"), []);
    });

    await t.test("a COMMIT that fails runs nothing", async () => {
      const { req } = await openTransaction(payload);
      await breakCommit("failed-commit", req);

      await assert.rejects(commitTransaction(req), isForeignKeyError);
      await setImmediate();

      assert.deepEqual(ran, []);
      assert.deepEqual(await storedTitles(payload, "failed-commit"), []);
    });
  } finally {
    await dropDb?.(payload);
    await payload.destroy();
  }
}
