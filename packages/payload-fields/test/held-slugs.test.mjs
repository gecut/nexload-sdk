import assert from "node:assert/strict";
import test from "node:test";

import { importSource } from "./admin-harness.mjs";

const { holdSlug, releaseSlugs } = await importSource("slug/held-slugs.ts");

/** Two requests of one transaction, as an adapter with sessions gives them. */
const createTransaction = () => {
  const payload = { db: { sessions: { one: {} } } };

  return () => ({ payload, headers: new Headers(), transactionID: Promise.resolve("one") });
};
const firstFree = (taken, isHeld) => ["a", "b", "c"].find((slug) => !taken.includes(slug) && !isHeld(slug)) ?? "none";
const hold = (req, owner, taken = [], place = "posts.slug.") => holdSlug({ req, owner, place }, async () => (typeof taken === "function" ? taken() : taken), firstFree);

test("the saves of one transaction choose different slugs", async () => {
  const request = createTransaction();
  assert.deepEqual((await Promise.all(["1", "2", "3"].map((id) => hold(request(), id)))).sort(), ["a", "b", "c"]);
  // The same document again, and the same slug in another index.
  assert.equal(await hold(request(), "1"), "a");
  assert.equal(await hold(request(), "4", [], "posts.slug.en"), "a");
  assert.equal(await hold(createTransaction()(), "5"), "a");
});

test("without a transaction the copies of one request share their slugs", async () => {
  const req = { payload: { db: {} }, headers: new Headers() };
  const copy = new Proxy(req, {});
  assert.deepEqual([await hold(req, "1"), await hold(copy, "2")], ["a", "b"]);
  assert.equal(await hold({ ...req, headers: new Headers() }, "3"), "a");
  // A request that somebody builds by hand can have no headers.
  const bare = { payload: { db: {} } };
  assert.deepEqual([await hold(bare, "1"), await hold(bare, "2")], ["a", "b"]);
});

test("a stored slug is left to the database", async () => {
  const req = createTransaction()();
  const data = {};
  await hold(req, data);
  await hold(req, "2");
  await releaseSlugs(req, [data]);
  assert.equal(await hold(req, "3"), "a");
  await releaseSlugs(req, ["unknown"]);
  assert.equal(await hold(req, "4"), "c");
});

test("a lookup that began before another document was stored does not give its slug away", async () => {
  const req = createTransaction()();
  let answer;
  await hold(req, "1");
  const slow = hold(req, "2", () => new Promise((resolve) => { answer = resolve; }));
  await new Promise((resolve) => { setImmediate(resolve); });
  await releaseSlugs(req, ["1"]);
  answer([]);
  assert.equal(await slow, "b");
  // Now a lookup sees what the database says.
  assert.equal(await hold(req, "3"), "a");
});

test("a failed lookup holds nothing", async () => {
  const req = createTransaction()();
  await assert.rejects(hold(req, "1", () => Promise.reject(new Error("no answer"))), /no answer/);
  assert.equal(await hold(req, "2"), "a");
});
