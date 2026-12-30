import assert from "node:assert/strict";
import { clearTimeout, setTimeout } from "node:timers";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";

import { createLocalReq } from "payload";

import { flushAfterCommit, runAfterCommit, withTransaction } from "../../dist/index.js";
import { importCopy } from "../import-copy.mjs";

export const ROLLED_BACK =
  "The transaction was rolled back before its commit, because an operation inside it failed.";
const ENDED_EARLY =
  "[payload-hooks] withTransaction: the transaction ended before the work finished";
const ENDED =
  "[payload-hooks] withTransaction: the transaction of the request has already ended, so use a new request";

/** Fails instead of waiting for a promise that never settles. */
function inTime(promise) {
  const { promise: late, reject } = Promise.withResolvers();
  const timer = setTimeout(reject, 5000, new Error("still pending after 5 s"));

  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

const createOrder = (payload, title, req) =>
  payload.create({ collection: "orders", data: { title, status: "new" }, req });

/** A nested create that fails, which makes Payload roll back the transaction of `req`. */
const createInvalidLog = (payload, req) =>
  payload.create({ collection: "logs", data: {}, req });

/** The cases of `withTransaction` that hold on every database. */
export async function runWithTransactionCases({
  payload,
  ran,
  steps,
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

  // The same call on the transaction of `withTransaction` and on the one that Payload opens for an operation.
  const owners = {
    withTransaction: (req, title, register) =>
      withTransaction(req, async () => {
        await createOrder(payload, title, req);
        register(req);
      }),
    Payload: async (req, title, register) => {
      steps.afterWrite = async ({ req }) => {
        delete steps.afterWrite;
        register(req);
      };
      await createOrder(payload, title, req);
    },
  };

  for (const [owner, save] of Object.entries(owners)) {
    await t.test(
      `a callback that calls withTransaction with the request of a commit by ${owner} is refused at once`,
      async () => {
        const title = `callback-${owner}`;
        const req = await createLocalReq({}, payload);
        const refused = [];
        let runs = 0;

        await inTime(
          save(req, title, (req) => {
            runAfterCommit(req, "nested", async () => {
              await withTransaction(req, async () => {
                runs += 1;
              }).catch(({ message }) => refused.push(message));
            });
          }),
        );

        assert.deepEqual(refused, [ENDED]);
        assert.equal(runs, 0);
        assert.equal(req.transactionID, undefined);
        assert.deepEqual(await storedTitles(payload, title), [title]);
      },
    );

    await t.test(
      `a background callback that goes on after a commit by ${owner} gets a transaction of its own`,
      async () => {
        const titles = [1, 2].map((number) => `background-${owner}-${number}`);
        const req = await createLocalReq({}, payload);

        await inTime(
          save(req, titles[0], (req) => {
            runAfterCommit(
              req,
              "nested",
              async () => {
                await sleep(20);
                await withTransaction(req, () => createOrder(payload, titles[1], req));
              },
              { background: true },
            );
          }),
        );

        assert.equal(await flushAfterCommit(payload), true);
        assert.deepEqual(await storedTitles(payload, ...titles), titles);
      },
    );

    await t.test(
      `an operation in a callback of a commit by ${owner} leaves no transaction open when its hook is refused`,
      async () => {
        const title = `callback-hook-${owner}`;
        const req = await createLocalReq({}, payload);
        const failures = [];

        await inTime(
          save(req, title, (req) => {
            runAfterCommit(req, "nested", async () => {
              steps.beforeWrite = ({ req }) => withTransaction(req, async () => {});

              try {
                await createOrder(payload, `${title}-nested`, req);
              } catch ({ message }) {
                failures.push(message);
              } finally {
                delete steps.beforeWrite;
              }
            });
          }),
        );

        assert.deepEqual(failures, [ENDED]);
        assert.deepEqual(Object.keys(payload.db.sessions), []);
        assert.deepEqual(await storedTitles(payload, title, `${title}-nested`), [title]);
      },
    );

    await t.test(
      `a callback that a callback of a commit by ${owner} registers is awaited`,
      async () => {
        const req = await createLocalReq({}, payload);
        const order = [];

        await save(req, `callback-chain-${owner}`, (req) => {
          runAfterCommit(req, "outer", () => {
            order.push("outer");
            runAfterCommit(req, "inner", async () => {
              await sleep(20);
              order.push("inner");
            });
            // A key that has started does not run again in the same flush.
            runAfterCommit(req, "outer", () => {
              order.push("again");
            });
          });
        });

        assert.deepEqual(order, ["outer", "inner"]);
      },
    );
  }

  await t.test(
    "calls of two copies with one request share its transaction to the end",
    async () => {
      const copy = await importCopy("transaction");

      for (const [owner, joiner, name] of [
        [withTransaction, copy.withTransaction, "opens"],
        [copy.withTransaction, withTransaction, "joins"],
      ]) {
        const titles = [1, 2, 3].map((number) => `copies-${name}-${number}`);
        const req = await createLocalReq({}, payload);

        const results = await Promise.allSettled([
          owner(req, () => createOrder(payload, titles[0], req)),
          joiner(req, async () => {
            await createOrder(payload, titles[1], req);
            await sleep(30);
            await createOrder(payload, titles[2], req);
          }),
        ]);

        assert.deepEqual(
          results.map(({ status }) => status),
          ["fulfilled", "fulfilled"],
        );
        // Which one of the two first orders is saved first is not fixed.
        assert.deepEqual((await storedTitles(payload, ...titles)).toSorted(), titles);

        // The joined call fails late, and what it wrote is not left behind.
        const undone = titles.map((title) => `${title}-undone`);
        const [first, second] = await Promise.allSettled([
          owner(req, () => createOrder(payload, undone[0], req)),
          joiner(req, async () => {
            await createOrder(payload, undone[1], req);
            await sleep(30);
            await createInvalidLog(payload, req);
          }),
        ]);

        assert.equal(first.reason.message, ROLLED_BACK);
        assert.equal(second.reason.name, "ValidationError");
        assert.deepEqual(await storedTitles(payload, ...undone), []);
      }
    },
  );

  await t.test(
    "a joined call beside a failing owner can resolve for data that is rolled back",
    async () => {
      const req = await createLocalReq({}, payload);
      const failure = new Error("owner failed");

      const [owner, joined] = await Promise.allSettled([
        withTransaction(req, async () => {
          throw failure;
        }),
        withTransaction(req, () => createOrder(payload, "beside-failure", req)),
      ]);

      assert.equal(owner.reason, failure);
      assert.equal(joined.status, "fulfilled");
      assert.deepEqual(await storedTitles(payload, "beside-failure"), []);
    },
  );
}
