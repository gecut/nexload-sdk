import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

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

test("a value leaves memory at its end of life without another call", async () => {
  const cache = createTtlCache(20);
  cache.set("t", "v");
  assert.equal(cache.size, 1);
  await delay(80);
  assert.equal(cache.size, 0);
});

test("each entry leaves at its own end, also after a renewal", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const cache = createTtlCache(100);
  cache.set("a", "1");
  cache.set("b", "2");
  t.mock.timers.tick(50);
  cache.set("a", "1b");
  t.mock.timers.tick(50);
  assert.equal(cache.size, 1);
  assert.equal(cache.get("a"), "1b");
  t.mock.timers.tick(50);
  assert.equal(cache.size, 0);
  cache.set("c", "3");
  t.mock.timers.tick(100);
  assert.equal(cache.size, 0);
});

test("a life longer than the longest timer still holds", async () => {
  const warnings = [];
  const onWarning = (warning) => warnings.push(warning.name);
  process.on("warning", onWarning);
  const cache = createTtlCache(2 ** 40);
  cache.set("t", "v");
  await delay(20);
  process.off("warning", onWarning);
  assert.equal(cache.get("t"), "v");
  assert.ok(!warnings.includes("TimeoutOverflowWarning"));
});

test("the cache does not keep the process alive", () => {
  const { publicKey, privateKey } = keyPair();
  const url = (path) => JSON.stringify(new URL(`../../dist/${path}`, import.meta.url).href);
  const script = `
    import { createSealer } from ${url("index.js")};
    import { createOpener } from ${url("open/index.js")};
    const token = await createSealer({ publicKey: ${JSON.stringify(publicKey)}, purpose: "p" }).seal(1);
    const opener = createOpener({ privateKeys: [${JSON.stringify(privateKey)}], purpose: "p", cacheTtlMs: 60_000 });
    console.log(await opener.open(token));
  `;
  // Far below the life of the entry, and long enough for a busy machine to start Node.
  const child = spawnSync(process.execPath, ["--input-type=module", "--eval", script], { encoding: "utf8", timeout: 20_000 });
  assert.equal(child.signal, null, child.stderr);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout.trim(), "1");
});
