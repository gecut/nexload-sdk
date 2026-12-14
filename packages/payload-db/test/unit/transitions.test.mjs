import assert from "node:assert/strict";
import test from "node:test";

import { claimField, claimLease, endLease, holdRow, touchRow, transition, withTransaction } from "../../dist/index.js";

/** A fake drizzle adapter that records the conditional update and returns `rows`. */
function fakeReq(rows, { slugKey = "sms_messages", transactionID, columns } = {}) {
  const calls = [];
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
  const req = {
    payload: {
      db: {
        drizzle: db,
        sessions: { t1: { db: makeDb("session") } },
        tables: { sms_messages: table },
        tableNameMap: new Map([[slugKey, "sms_messages"]]),
        operators: { and: op("and"), equals: op("equals"), in: op("in"), isNull: op("isNull"), less_than: op("lt"), or: op("or") },
      },
    },
    ...(transactionID === undefined ? {} : { transactionID }),
  };
  return { req, calls };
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

test("holdRow throws without a transaction", async () => {
  const { req, calls } = fakeReq([{ id: 1 }]);
  await assert.rejects(holdRow(req, "sms-messages", 1, ["a"]), /needs an open transaction/);
  assert.equal(calls.length, 0);
});

test("holdRow locks on the open transaction", async () => {
  const { req, calls } = fakeReq([{ id: 1 }], { transactionID: "t1" });
  assert.equal(await holdRow(req, "sms-messages", 1, ["a"]), true);
  assert.equal(calls[0].db, "session");
});

test("touchRow updates without a transaction", async () => {
  const { req, calls } = fakeReq([{ id: 1 }]);
  assert.equal(await touchRow(req, "sms-messages", 1, ["a"]), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].db, "pool");
  assert.ok("updatedAt" in calls[0].values);

  const none = fakeReq([]);
  assert.equal(await touchRow(none.req, "sms-messages", 1, ["a"]), false);
});

test("resolves camelCase slugs like Payload", async () => {
  const { req, calls } = fakeReq([{ id: 1 }], { slugKey: "sms_messages" });
  assert.equal(await claimField(req, "smsMessages", 1, "status", ["a"], "b"), true);
  assert.equal(calls.length, 1);
  const dashed = fakeReq([{ id: 1 }]);
  assert.equal(await claimField(dashed.req, "sms-messages", 1, "status", ["a"], "b"), true);
});

test("runs on the request session", async () => {
  const { req, calls } = fakeReq([{ id: 1 }], { transactionID: "t1" });
  assert.equal(await claimField(req, "sms-messages", 1, "status", ["a"], "b"), true);
  assert.equal(calls[0].db, "session");
  assert.equal(calls.filter((call) => call.db === "pool").length, 0);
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
