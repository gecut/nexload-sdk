import assert from "node:assert/strict";
import test from "node:test";

import { setup, usesTransactions } from "./fixture.mjs";

// SQLite runs without transactions here (one connection), so concurrent claims interleave instead of failing with
// SQLITE_BUSY. Postgres runs with them, as in production.
const h = await setup({ transactions: false });

test.after(() => h.destroy());

test("the claims run in transactions on Postgres", async () => {
  assert.equal(await usesTransactions(h.payload), process.env.NEXLOAD_TEST_DB === "postgres");
});

test("two workers claiming at once never get the same message", async () => {
  await h.provider();

  const ids = [];

  for (let i = 0; i < 10; i++) ids.push((await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: String(i) } })).id);

  const [a, b] = await Promise.all([h.claim(60_000, 10), h.claim(60_000, 10)]);
  const first = a.messages.map((m) => m.messageId);
  const second = b.messages.map((m) => m.messageId);

  assert.equal(first.filter((id) => second.includes(id)).length, 0);
  assert.deepEqual([...first, ...second].sort(), [...ids].sort());
  for (const id of ids) assert.equal((await h.message(id)).claims, 1);
});

test("a claim takes one statement and runs no update of a single message", async () => {
  const ids = [];

  for (let i = 0; i < 5; i++) ids.push((await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: String(i) } })).id);

  const { payload } = h;
  const { drizzle } = payload.db;
  const originals = { payload: payload.update, drizzle: drizzle.update };
  const calls = { payload: 0, drizzle: 0 };

  payload.update = (...args) => {
    calls.payload += 1;

    return originals.payload.apply(payload, args);
  };
  drizzle.update = (...args) => {
    calls.drizzle += 1;

    return originals.drizzle.apply(drizzle, args);
  };

  let claim;

  try {
    claim = await h.claim();
  } finally {
    payload.update = originals.payload;
    drizzle.update = originals.drizzle;
  }

  assert.deepEqual(claim.messages.map((message) => message.messageId).sort(), ids.sort());
  assert.deepEqual(calls, { payload: 0, drizzle: 1 });
  for (const id of ids) assert.equal((await h.message(id)).claims, 1);
});
