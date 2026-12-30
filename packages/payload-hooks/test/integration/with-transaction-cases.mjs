import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import { createLocalReq } from "payload";

import { withTransaction } from "../../dist/index.js";

export const ROLLED_BACK =
  "The transaction was rolled back before its commit, because an operation inside it failed.";
const ENDED_EARLY =
  "[payload-hooks] withTransaction: the transaction ended before the work finished";

const createOrder = (payload, title, req) =>
  payload.create({ collection: "orders", data: { title, status: "new" }, req });

/** A nested create that fails, which makes Payload roll back the transaction of `req`. */
const createInvalidLog = (payload, req) =>
  payload.create({ collection: "logs", data: {}, req });

/** The cases of `withTransaction` that hold on every database. */
export async function runWithTransactionCases({
  payload,
  ran,
  storedTitles,
  t,
}) {
  await t.test(
    "withTransaction commits, returns the value and then runs the callbacks",
    async () => {
      const req = await createLocalReq({}, payload);
      ran.length = 0;

      const id = await withTransaction(req, async () => {
        const order = await createOrder(payload, "with-commit-1", req);
        await createOrder(payload, "with-commit-2", req);
        assert.ok(payload.db.sessions[req.transactionID]);
        assert.deepEqual(ran, []);

        return order.id;
      });

      assert.deepEqual(ran, [`${id}:new`, `${id + 1}:new`]);
      assert.equal(req.transactionID, undefined);
      assert.deepEqual(
        await storedTitles(payload, "with-commit-1", "with-commit-2"),
        ["with-commit-1", "with-commit-2"],
      );
    },
  );

  await t.test(
    "withTransaction rolls back and rethrows the same error",
    async () => {
      const req = await createLocalReq({}, payload);
      const failure = new Error("work failed");
      ran.length = 0;

      await assert.rejects(
        withTransaction(req, async () => {
          await createOrder(payload, "with-failure", req);
          throw failure;
        }),
        (error) => error === failure,
      );
      await setImmediate();

      assert.deepEqual(ran, []);
      assert.equal(req.transactionID, undefined);
      assert.deepEqual(await storedTitles(payload, "with-failure"), []);
    },
  );

  await t.test(
    "a nested withTransaction joins and leaves the commit to the outer one",
    async () => {
      const req = await createLocalReq({}, payload);
      ran.length = 0;

      await withTransaction(req, async () => {
        const id = req.transactionID;
        await withTransaction(req, async () => {
          assert.equal(req.transactionID, id);
          await createOrder(payload, "with-nested", req);
        });
        assert.equal(req.transactionID, id);
        assert.ok(payload.db.sessions[id]);
        assert.deepEqual(ran, []);
      });

      assert.equal(ran.length, 1);
      assert.deepEqual(await storedTitles(payload, "with-nested"), [
        "with-nested",
      ]);

      const failure = new Error("outer failed");
      ran.length = 0;
      await assert.rejects(
        withTransaction(req, async () => {
          await withTransaction(req, () =>
            createOrder(payload, "with-nested-undone", req),
          );
          throw failure;
        }),
        (error) => error === failure,
      );
      await setImmediate();

      assert.deepEqual(ran, []);
      assert.deepEqual(await storedTitles(payload, "with-nested-undone"), []);
    },
  );

  await t.test(
    "withTransaction rejects when a swallowed nested failure ended its transaction",
    async () => {
      const req = await createLocalReq({}, payload);
      ran.length = 0;

      await assert.rejects(
        withTransaction(req, async () => {
          await createOrder(payload, "with-swallowed", req);
          await createInvalidLog(payload, req).catch(() => {});

          return 1;
        }),
        { message: ENDED_EARLY },
      );
      await setImmediate();

      assert.deepEqual(ran, []);
      assert.equal(req.transactionID, undefined);
      assert.deepEqual(await storedTitles(payload, "with-swallowed"), []);
    },
  );

  await t.test(
    "the outer withTransaction rejects when a nested one was swallowed",
    async () => {
      const req = await createLocalReq({}, payload);
      const nested = [];

      await assert.rejects(
        withTransaction(req, async () => {
          await createOrder(payload, "with-swallowed-nested", req);
          await withTransaction(req, () =>
            createInvalidLog(payload, req).catch(() => {}),
          ).catch(({ message }) => nested.push(message));
        }),
        { message: ENDED_EARLY },
      );

      assert.deepEqual(nested, [ENDED_EARLY]);
      assert.deepEqual(
        await storedTitles(payload, "with-swallowed-nested"),
        [],
      );
    },
  );
}
