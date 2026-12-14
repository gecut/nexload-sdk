import assert from "node:assert/strict";
import test from "node:test";

import { claimField, claimLease } from "../../dist/index.js";

/** A fake drizzle adapter that records the conditional update and returns `rows`. */
function fakeReq(rows) {
  const calls = [];
  const op = (name) => (...args) => ({ op: name, args });
  const db = {
    update(table) {
      return {
        set(values) {
          return {
            where(condition) {
              return {
                async returning() {
                  calls.push({ table, values, condition });
                  return rows;
                },
              };
            },
          };
        },
      };
    },
  };
  const table = { id: "id", status: "status", claimedAt: "claimed_at", note: "note" };
  const req = {
    payload: {
      db: {
        drizzle: db,
        tables: { sms_messages: table },
        tableNameMap: new Map([["sms_messages", "sms_messages"]]),
        operators: { and: op("and"), equals: op("equals"), in: op("in"), isNull: op("isNull"), less_than: op("lt"), or: op("or") },
      },
    },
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
