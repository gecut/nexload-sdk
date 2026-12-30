import assert from "node:assert/strict";
import test from "node:test";

import { importSource } from "./admin-harness.mjs";

const { holdSlug, keepSlugs, releaseSlugs } = await importSource("slug/held-slugs.ts");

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
  await hold(req, "1");
  await hold(req, "2");
  await releaseSlugs(req, "1");
  assert.equal(await hold(req, "3"), "a");
  await releaseSlugs(req, "unknown");
  assert.equal(await hold(req, "4"), "c");
});

test("a new document gives all its slugs back by one of them", async () => {
  const req = createTransaction()();
  const [creator, other] = [{}, {}];
  const en = "posts.slug.en";
  await hold(req, creator);
  await hold(req, creator, [], en);
  await hold(req, other);
  await releaseSlugs(req, "1", [{ place: "posts.slug.", slug: "unknown" }, { place: en, slug: "a" }]);
  assert.equal(await hold(req, "2"), "a");
  assert.equal(await hold(req, "2", [], en), "a");
  // The slug of the other new document is still held, and a document that nobody knows gives nothing back.
  await releaseSlugs(req, "3", [{ place: "posts.slug.", slug: "unknown" }]);
  assert.equal(await hold(req, "4"), "c");
});

test("a new document keeps only the slugs that it stores", async () => {
  const req = createTransaction()();
  const creator = {};
  await hold(req, creator);
  await keepSlugs({ req, owner: creator, index: "posts.slug." }, [{ place: "posts.slug.", slug: "b" }]);
  assert.equal(await hold(req, "1"), "a");
  assert.equal(await hold(req, "2"), "c");
  await releaseSlugs(req, "3", [{ place: "posts.slug.", slug: "b" }]);
  assert.equal(await hold(req, "4"), "b");
});

test("a new document with two slugs keeps the one of the other field", async () => {
  const req = createTransaction()();
  const creator = {};
  const [slug, short] = ["posts.slug.", "posts.short."];
  await hold(req, creator, [], slug);
  await hold(req, creator, [], `${short}en`);
  await hold(req, creator, [], `${short}fa`);
  // Each field keeps its own slugs, in every locale. The second one gives the slug of one locale up.
  await keepSlugs({ req, owner: creator, index: slug }, [{ place: slug, slug: "a" }]);
  await keepSlugs({ req, owner: creator, index: short }, [{ place: `${short}en`, slug: "a" }]);
  assert.equal(await hold(req, "1", [], slug), "b");
  assert.equal(await hold(req, "1", [], `${short}en`), "b");
  assert.equal(await hold(req, "1", [], `${short}fa`), "a");
  // After the save one of them gives both back.
  await releaseSlugs(req, "2", [{ place: slug, slug: "a" }]);
  assert.equal(await hold(req, "3", [], slug), "a");
  assert.equal(await hold(req, "3", [], `${short}en`), "a");
});

test("a lookup that began before another document was stored does not give its slug away", async () => {
  const req = createTransaction()();
  let answer;
  await hold(req, "1");
  const slow = hold(req, "2", () => new Promise((resolve) => { answer = resolve; }));
  await new Promise((resolve) => { setImmediate(resolve); });
  await releaseSlugs(req, "1");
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
