import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { claimField, claimLease, claimUnset, endLease, holdRow, touchRow, transition, withTransaction } from "../../dist/index.js";

/**
 * A fake SQL adapter that records each conditional update and returns `rows`: `updates` holds the calls of `updateOne`,
 * `calls` those of drizzle. The collection has one text field per column, unless `fields` names its own.
 */
function fakeReq(rows, { slug = "sms-messages", slugKey = "sms_messages", transactionID, columns, fields } = {}) {
  const calls = [];
  const updates = [];
  const op = (name) => (...args) => ({ op: name, args });
  const makeDb = (label) => ({
    update(table) {
      return {
        set(values) {
          return {
            where(condition) {
              return {
                async returning() {
                  calls.push({ table, values, condition, db: label });
                  return rows;
                },
              };
            },
          };
        },
      };
    },
  });
  const db = makeDb("pool");
  const table = columns ?? { id: "id", status: "status", claimedAt: "claimed_at", note: "note", updatedAt: "updated_at" };
  const flattenedFields = fields ?? Object.keys(table).map((name) => ({ name, type: "text" }));
  const req = {
    payload: {
      collections: { [slug]: { config: { slug, flattenedFields } } },
      db: {
        async updateOne(args) {
          updates.push(args);
          return rows[0] ?? null;
        },
        drizzle: db,
        sessions: { t1: { db: makeDb("session") } },
        tables: { sms_messages: table },
        tableNameMap: new Map([[slugKey, "sms_messages"]]),
        operators: { and: op("and"), equals: op("equals"), in: op("in"), isNull: op("isNull"), less_than: op("lt"), or: op("or") },
      },
    },
    ...(transactionID === undefined ? {} : { transactionID }),
  };
  return { req, calls, updates };
}

test("a non-SQL adapter is a TypeError", async () => {
  await assert.rejects(claimLease({ payload: { db: {} } }, "sms-messages", 1, new Date(), new Date()), (error) => {
    assert.ok(error instanceof TypeError);
    assert.match(error.message, /requires a SQL database adapter/);
    return true;
  });
});

test("claimLease sets claimed and claimedAt, and reports whether a row changed", async () => {
  const now = new Date("2026-12-14T10:00:00.000Z");
  const won = fakeReq([{ id: 1 }]);
  assert.equal(await claimLease(won.req, "sms-messages", 1, now, new Date(now.getTime() - 1000)), true);
  assert.deepEqual(won.calls[0].values, { status: "claimed", claimedAt: now.toISOString() });

  const lost = fakeReq([]);
  assert.equal(await claimLease(lost.req, "sms-messages", 1, now, now), false);
});

test("a collection or column without a table is a TypeError", async () => {
  const { req } = fakeReq([]);
  await assert.rejects(claimLease(req, "unknown", 1, new Date(), new Date()), TypeError);
  await assert.rejects(claimField(req, "sms-messages", 1, "missing", ["a"], "b"), TypeError);
});

const NEEDS_TRANSACTION = { name: "TypeError", message: /needs an open transaction/ };

test("holdRow throws without a transaction", async () => {
  const { req, updates } = fakeReq([{ id: 1 }]);
  await assert.rejects(holdRow(req, "sms-messages", 1, ["a"]), NEEDS_TRANSACTION);
  assert.equal(updates.length, 0);
});

test("holdRow with a promise of null is a TypeError", async () => {
  const { req, updates } = fakeReq([{ id: 1 }], { transactionID: Promise.resolve(null) });
  await assert.rejects(holdRow(req, "sms-messages", 1, ["a"]), NEEDS_TRANSACTION);
  assert.equal(updates.length, 0);
});

test("holdRow locks on the open transaction", async () => {
  for (const transactionID of ["t1", Promise.resolve("t1")]) {
    const { req, updates } = fakeReq([{ id: 1 }], { transactionID });
    assert.equal(await holdRow(req, "sms-messages", 1, ["a"]), true);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].req, req);
  }
});

test("holdRow is a TypeError when the transaction ends during the update", async () => {
  const { req } = fakeReq([{ id: 1 }], { transactionID: "t1" });
  const { db } = req.payload;
  db.updateOne = async () => {
    delete db.sessions.t1;
    return { id: 1 };
  };
  await assert.rejects(holdRow(req, "sms-messages", 1, ["a"]), NEEDS_TRANSACTION);
});

test("touchRow updates without a transaction", async () => {
  const { req, updates } = fakeReq([{ id: 1 }]);
  assert.equal(await touchRow(req, "sms-messages", 1, ["a"]), true);
  assert.equal(updates.length, 1);
  assert.deepEqual(Object.keys(updates[0].data), ["updatedAt"]);

  const none = fakeReq([]);
  assert.equal(await touchRow(none.req, "sms-messages", 1, ["a"]), false);
});

test("resolves camelCase slugs like Payload", async () => {
  const { req, updates } = fakeReq([{ id: 1 }], { slug: "smsMessages", slugKey: "sms_messages" });
  assert.equal(await claimField(req, "smsMessages", 1, "status", ["a"], "b"), true);
  assert.equal(updates.length, 1);
  const dashed = fakeReq([{ id: 1 }]);
  assert.equal(await claimField(dashed.req, "sms-messages", 1, "status", ["a"], "b"), true);
});

test("runs on the request session", async () => {
  const { req, calls, updates } = fakeReq([{ id: 1 }], { transactionID: "t1" });
  assert.equal(await claimLease(req, "sms-messages", 1, new Date(), new Date()), true);
  assert.deepEqual(calls.map((call) => call.db), ["session"]);

  // Payload finds the session of the request that it gets. The integration tests prove it with a rollback.
  assert.equal(await claimField(req, "sms-messages", 1, "status", ["a"], "b"), true);
  assert.equal(await claimUnset(req, "sms-messages", 1, "note", "b"), true);
  assert.equal(await touchRow(req, "sms-messages", 1, ["a"]), true);
  assert.deepEqual(updates.map((update) => update.req === req), [true, true, true]);
});

test("each update is one conditional statement", async () => {
  const { req, updates } = fakeReq([{ id: 1 }]);
  await claimField(req, "sms-messages", 1, "status", ["a"], "b");
  await claimUnset(req, "sms-messages", 1, "note", "b", ["a"]);
  await touchRow(req, "sms-messages", 1, ["a"]);
  for (const update of updates) {
    // Payload applies a condition only without a separate `id`.
    assert.ok(!("id" in update));
    assert.deepEqual(update.options, { atomic: true });
  }
  assert.equal(updates.length, 3);
});

test("a field that is not one column of the collection is a TypeError", async () => {
  const columns = { id: "id", status: "status", delivery_status: "delivery_status", updatedAt: "updated_at" };
  const fields = [
    { name: "status", type: "select" },
    { name: "items", type: "array", flattenedFields: [{ name: "name", type: "text" }] },
    { name: "delivery", type: "group", flattenedFields: [{ name: "status", type: "select" }] },
    { name: "updatedAt", type: "date" },
  ];
  const { req, updates } = fakeReq([{ id: 1 }], { slug: "kit-jobs", slugKey: "kit_jobs", columns, fields });

  for (const field of ["missing", "items", "delivery", "delivery_missing"]) {
    const error = { name: "TypeError", message: new RegExp(`no column "${field}" on "kit-jobs"`) };
    await assert.rejects(claimField(req, "kit-jobs", 1, field, ["a"], "b"), error);
    await assert.rejects(claimUnset(req, "kit-jobs", 1, field, "b"), error);
  }
  assert.equal(updates.length, 0);

  assert.equal(await claimField(req, "kit-jobs", 1, "delivery_status", ["a"], "b"), true);
  assert.deepEqual(updates[0].data.delivery, { status: "b" });
});

/** A request that records Payload transaction calls and update calls. */
function txnReq(rows) {
  const base = fakeReq(rows);
  const events = [];
  const payload = base.req.payload;
  payload.db.beginTransaction = async () => {
    events.push("begin");
    return "t1";
  };
  payload.db.commitTransaction = async () => {
    events.push("commit");
  };
  payload.db.rollbackTransaction = async () => {
    events.push("rollback");
  };
  payload.update = async ({ data }) => ({ id: 1, ...data });
  base.req.payload = payload;
  base.req.payload.config = {};
  return { ...base, events };
}

test("withTransaction commits an owned transaction and rolls back on throw", async () => {
  const ok = txnReq([]);
  assert.equal(await withTransaction(ok.req, async () => "done"), "done");
  assert.deepEqual(ok.events, ["begin", "commit"]);

  const bad = txnReq([]);
  await assert.rejects(
    withTransaction(bad.req, async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.deepEqual(bad.events, ["begin", "rollback"]);
});

const ROLLED_BACK = { name: "Error", message: /rolled back before its commit/ };

test("withTransaction rejects when its transaction ended inside work", async () => {
  const ways = {
    "Payload forgot it": (req) => {
      delete req.transactionID;
    },
    "another one took its place": (req) => {
      req.transactionID = "t2";
    },
    "its session has ended": (req) => {
      delete req.payload.db.sessions.t1;
    },
  };

  for (const [name, change] of Object.entries(ways)) {
    const { req, events } = txnReq([]);
    await assert.rejects(withTransaction(req, async () => change(req)), ROLLED_BACK, name);
    assert.deepEqual(events, ["begin", "rollback"], name);
    // A transaction of someone else stays on the request.
    assert.equal(req.transactionID, name === "another one took its place" ? "t2" : undefined, name);
  }
});

test("withTransaction rejects with the cause when the database refuses a statement before the commit", async () => {
  const { req, events } = txnReq([]);
  const refusal = new Error("current transaction is aborted");
  req.payload.db.sessions.t1.db.execute = async () => {
    throw refusal;
  };
  await assert.rejects(withTransaction(req, async () => "done"), (error) => {
    assert.match(error.message, ROLLED_BACK.message);
    assert.equal(error.cause, refusal);
    return true;
  });
  assert.deepEqual(events, ["begin", "rollback"]);
  assert.equal(req.transactionID, undefined);
});

test("withTransaction commits on an adapter that lists no sessions", async () => {
  const { req, events } = txnReq([]);
  delete req.payload.db.sessions;
  assert.equal(await withTransaction(req, async () => "done"), "done");
  assert.deepEqual(events, ["begin", "commit"]);
});

test("a rollback that fails keeps the error of work", async () => {
  const { req } = txnReq([]);
  req.payload.db.rollbackTransaction = async () => {
    throw new Error("connection lost");
  };
  await assert.rejects(
    withTransaction(req, async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.equal(req.transactionID, undefined);
});

/** Lets `count` microtasks pass. */
async function ticks(count) {
  for (let i = 0; i < count; i += 1) await undefined;
}

/** A request whose adapter keeps `sessions` like Payload does, under a new id for each transaction. */
function sessionReq({ execute } = {}) {
  const { req } = fakeReq([]);
  const events = [];
  let begun = 0;
  const end = (name) => async (id) => {
    delete req.payload.db.sessions[id];
    events.push(`${name} ${id}`);
  };

  Object.assign(req.payload.db, {
    sessions: {},
    async beginTransaction() {
      begun += 1;
      req.payload.db.sessions[`t${begun}`] = { db: { execute } };
      events.push(`begin t${begun}`);
      return `t${begun}`;
    },
    commitTransaction: end("commit"),
    rollbackTransaction: end("rollback"),
  });

  return { req, events };
}

test("a transaction never ends under a call that starts right after another one", async () => {
  const failure = new Error("owner failed");

  // The owner notices the end of the first call some microtasks later, so the second one starts at each of them.
  for (const execute of [undefined, async () => {}]) {
    for (const fails of [false, true]) {
      for (let gap = 0; gap < 20; gap += 1) {
        const { req, events } = sessionReq({ execute });
        const { sessions } = req.payload.db;
        const name = `gap ${gap}, ${fails ? "failing" : "succeeding"} owner, ${execute ? "with" : "without"} a check`;
        let used;

        const [owner, branch] = await Promise.allSettled([
          withTransaction(req, async () => {
            if (fails) throw failure;
          }),
          (async () => {
            await withTransaction(req, () => sleep(1));
            await ticks(gap);
            await withTransaction(req, async () => {
              used = req.transactionID;
              assert.ok(sessions[used], `${name}: open at the start`);
              await ticks(50);
              assert.equal(req.transactionID, used, `${name}: still on the request`);
              assert.ok(sessions[used], `${name}: open at the end`);
            });
          })(),
        ]);

        assert.equal(owner.reason, fails ? failure : undefined, name);
        assert.equal(branch.reason, undefined, name);

        const first = `${fails ? "rollback" : "commit"} t1`;
        assert.deepEqual(events, used === "t1" ? ["begin t1", first] : ["begin t1", first, "begin t2", "commit t2"], name);
        assert.equal(req.transactionID, undefined, name);
      }
    }
  }
});

test("the owner waits for a call that joins during its check before the commit", async () => {
  let late;
  const { req, events } = sessionReq({
    execute: async () => {
      late ??= withTransaction(req, async () => {
        await sleep(10);
        events.push(`late in ${req.transactionID}`);
      });
    },
  });

  await withTransaction(req, async () => {});
  await late;
  assert.deepEqual(events, ["begin t1", "late in t1", "commit t1"]);
});

test("a request does not keep the results of its finished calls", async () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc");
  const { req } = sessionReq();
  // The adapter runs without transactions, so Payload leaves a promise of null on the request and every call joins it.
  req.payload.db.beginTransaction = async () => null;

  const results = [];
  for (let i = 0; i < 5; i += 1) results.push(new WeakRef(await withTransaction(req, async () => ({ i }))));

  // A WeakRef holds its target until the running job ends.
  await sleep(1);
  gc();
  assert.deepEqual(results.map((ref) => ref.deref()), results.map(() => undefined));
  assert.equal(await req.transactionID, null);
});

test("withTransaction never commits a joined transaction", async () => {
  const joined = txnReq([]);
  joined.req.transactionID = "t1";
  assert.equal(await withTransaction(joined.req, async () => 7), 7);
  await assert.rejects(
    withTransaction(joined.req, async () => {
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.deepEqual(joined.events, []);
});

test("endLease and transition return null when no row matches", async () => {
  const lease = txnReq([]);
  assert.equal(await endLease(lease.req, "sms-messages", 1, "2026-12-14T10:00:00.000Z", { status: "sent" }), null);
  const move = txnReq([]);
  assert.equal(await transition(move.req, "sms-messages", 1, "queued", { status: "sent" }), null);
});

test("transition returns the updated document when a row matches", async () => {
  const move = txnReq([{ id: 1 }]);
  const doc = await transition(move.req, "sms-messages", 1, "queued", { status: "sent" });
  assert.equal(doc?.status, "sent");
  assert.deepEqual(move.events, ["begin", "commit"]);
});

test("a missing status column throws the clear TypeError", async () => {
  const columns = { id: "id", claimedAt: "claimed_at", updatedAt: "updated_at" };
  const { req } = fakeReq([{ id: 1 }], { columns, transactionID: "t1" });
  await assert.rejects(holdRow(req, "sms-messages", 1, ["a"]), /no column "status" on "sms-messages"/);
  await assert.rejects(touchRow(req, "sms-messages", 1, ["a"]), /no column "status" on "sms-messages"/);
  await assert.rejects(claimLease(req, "sms-messages", 1, new Date(), new Date()), /no column "status" on "sms-messages"/);
});

test("a missing claimedAt column throws the clear TypeError", async () => {
  const columns = { id: "id", status: "status" };
  const { req } = fakeReq([{ id: 1 }], { columns });
  await assert.rejects(claimLease(req, "sms-messages", 1, new Date(), new Date()), /no column "claimedAt" on "sms-messages"/);
});
