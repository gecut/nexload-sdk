import assert from "node:assert/strict";
import test from "node:test";

import { createSealer } from "../../dist/index.js";
import { createTtlCache } from "../../dist/open/cache.js";
import { createOpener } from "../../dist/open/index.js";
import { keyPair } from "./fixtures.mjs";

test("hit within the TTL, miss after it, expired entries pruned", () => {
  let now = 1_000;
  const cache = createTtlCache(500, () => now);
  cache.set("t1", "v1");
  now += 499;
  assert.equal(cache.get("t1"), "v1");
  now += 1;
  assert.equal(cache.get("t1"), undefined);
  assert.equal(cache.size, 0);
});

test("get does not prune other entries; set prunes the expired ones", () => {
  let now = 0;
  const cache = createTtlCache(100, () => now);
  cache.set("a", "1");
  now = 50;
  cache.set("b", "2");
  now = 120;
  assert.equal(cache.get("b"), "2");
  assert.equal(cache.size, 2);
  cache.set("c", "3");
  assert.equal(cache.size, 2);
  assert.equal(cache.get("a"), undefined);
});

test("cache evicts the oldest entry past maxEntries", () => {
  const cache = createTtlCache(1_000, () => 0, { maxEntries: 2 });
  cache.set("a", "1");
  cache.set("b", "2");
  cache.set("c", "3");
  assert.equal(cache.size, 2);
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.get("b"), "2");
  assert.equal(cache.get("c"), "3");
});

test("setting an existing token renews it as the newest entry", () => {
  const cache = createTtlCache(1_000, () => 0, { maxEntries: 2 });
  cache.set("a", "1");
  cache.set("b", "2");
  cache.set("a", "1b");
  cache.set("c", "3");
  assert.equal(cache.get("a"), "1b");
  assert.equal(cache.get("b"), undefined);
});

test("the default bound is 256 entries", () => {
  const cache = createTtlCache(1_000, () => 0);
  for (let index = 0; index < 300; index += 1) cache.set(`t${index}`, "v");
  assert.equal(cache.size, 256);
  assert.equal(cache.get("t0"), undefined);
  assert.equal(cache.get("t299"), "v");
});

test("ttl 0 stores nothing", () => {
  const cache = createTtlCache(0);
  cache.set("t", "v");
  assert.equal(cache.get("t"), undefined);
  assert.equal(cache.size, 0);
});

test("opener with cacheTtlMs 0 opens the same token repeatedly", async () => {
  const { publicKey, privateKey } = keyPair();
  const token = await createSealer({ publicKey, purpose: "p" }).seal({ a: 1 });
  const opener = createOpener({ privateKeys: [privateKey], purpose: "p", cacheTtlMs: 0 });
  assert.deepEqual(await opener.open(token), { a: 1 });
  assert.deepEqual(await opener.open(token), { a: 1 });
});

test("cached opens return a fresh value each time", async () => {
  const { publicKey, privateKey } = keyPair();
  const token = await createSealer({ publicKey, purpose: "p" }).seal({ list: [1] });
  const opener = createOpener({ privateKeys: [privateKey], purpose: "p" });
  const first = await opener.open(token);
  first.list.push(2);
  assert.deepEqual(await opener.open(token), { list: [1] });
});

test("a cached token still checks purpose", async () => {
  const { publicKey, privateKey } = keyPair();
  const token = await createSealer({ publicKey, purpose: "p" }).seal(1);
  await createOpener({ privateKeys: [privateKey], purpose: "p" }).open(token);
  await assert.rejects(createOpener({ privateKeys: [privateKey], purpose: "q" }).open(token), { code: "SEAL_PURPOSE_MISMATCH" });
});
