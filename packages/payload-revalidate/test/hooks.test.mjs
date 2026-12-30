import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { test } from "node:test";

import { getLogContext, withLogContext } from "@nexload-sdk/logger";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createRevalidator } from "../dist/index.js";
import { createRevalidatorWith } from "../dist/revalidator.js";
import { createTestRevalidator } from "../dist/testing.js";
import { advance } from "./clock.mjs";
import { makeCommitAwarePayload, makeReq } from "./fake-request.mjs";

test("no transaction flushes on microtask", async () => {
  const { logger } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const req = makeReq();
  const hookPromise = afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  assert.equal(calls.length, 0);
  await hookPromise;
  await revalidator.flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { tags: ["p:a"], paths: [] });
});

test("waits for transaction before flushing", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const req = makeReq({ transactionID: "tx1" });
  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(calls.length, 0);

  delete req.transactionID;
  await revalidator.flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { tags: ["p:a"], paths: [] });
});

test("waits for Promise transactionID before polling for removal", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const req = makeReq({ transactionID: Promise.resolve("tx2") });
  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  req.transactionID = "tx2";
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(calls.length, 0);

  delete req.transactionID;
  await revalidator.flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { tags: ["p:a"], paths: [] });
});

test("falsy Promise transactionID left in place flushes on microtask without waiting for cap", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const req = makeReq({ transactionID: Promise.resolve(undefined) });
  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  const start = Date.now();
  await revalidator.flush();
  const elapsed = Date.now() - start;

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { tags: ["p:a"], paths: [] });
  assert.ok(elapsed < 500, `Expected elapsed < 500ms, got ${elapsed}ms`);
});

test("two hooks in same req merge into one deduplicated batch", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => ["products", `p:${doc.slug}`],
  });

  const req = makeReq({ transactionID: "tx-merge" });
  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });
  await afterChange[0]({
    doc: { id: 2, slug: "b" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  delete req.transactionID;
  await revalidator.flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { tags: ["products", "p:a", "p:b"], paths: [] });
});

test("two reqs produce two separate batches", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req: makeReq(),
    collection: { slug: "products" },
  });
  await afterChange[0]({
    doc: { id: 2, slug: "b" },
    previousDoc: {},
    operation: "create",
    req: makeReq(),
    collection: { slug: "products" },
  });

  await revalidator.flush();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls, [
    { tags: ["p:a"], paths: [] },
    { tags: ["p:b"], paths: [] },
  ]);
});

/** Runs `flush()` on the mock clock, checks that it still waits after 4,999 ms, and gives the time it took. */
async function timeFlush(t, revalidator) {
  const start = Date.now();
  let elapsed;

  void revalidator.flush().then(() => {
    elapsed = Date.now() - start;
  });
  await advance(t, 4999);
  assert.equal(elapsed, undefined);
  await advance(t, 1);
  assert.equal(elapsed, 5000);

  return elapsed;
}

test("wait cap drops batch after ~5000ms when transaction stays open", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const req = makeReq({ transactionID: "tx-stuck" });
  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  const elapsed = await timeFlush(t, revalidator);

  assert.ok(elapsed >= 4900, `Expected elapsed >= 4900ms, got ${elapsed}ms`);
  assert.ok(elapsed < 7000, `Expected elapsed < 7000ms, got ${elapsed}ms`);
  assert.equal(calls.length, 0);
  assert.ok(entries.some((e) => e.event === "revalidate.flush.timeout"));
  assert.ok(!entries.some((e) => e.event === "revalidate.batch.dropped"));

  await advance(t, 10);
  assert.equal(
    entries.filter((e) => e.event === "revalidate.batch.dropped").length,
    1,
  );
  assert.equal(calls.length, 0);
});

test("promise transactionID then resolved id merges into one entry", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const req = makeReq({ transactionID: Promise.resolve("tx1") });
  const run = (doc) =>
    afterChange[0]({
      doc,
      previousDoc: {},
      operation: "create",
      req,
      collection: { slug: "products" },
    });

  await run({ id: 1, slug: "a" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  req.transactionID = "tx1";
  await run({ id: 1, slug: "b" });
  delete req.transactionID;
  await revalidator.flush();

  assert.equal(calls.length, 1);
  assert.deepEqual([...calls[0].tags].sort(), ["p:a", "p:b"]);
});

test("skipRevalidate and slug mismatch are no-ops without invoking rules", async () => {
  let ruleCalls = 0;
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => {
      ruleCalls += 1;
      return [`p:${doc.slug}`];
    },
  });

  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req: makeReq({ context: { skipRevalidate: true } }),
    collection: { slug: "products" },
  });
  await afterChange[0]({
    doc: { id: 2, slug: "b" },
    previousDoc: {},
    operation: "create",
    req: makeReq(),
    collection: { slug: "pages" },
  });

  await revalidator.flush();
  assert.equal(ruleCalls, 0);
  assert.equal(calls.length, 0);
});

test("skipRevalidate and slug mismatch also hold for deletes and globals", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterDelete } = revalidator.hooks("products", { tags: ["products"] });
  const { afterChange } = revalidator.globalHooks("settings", {
    tags: ["settings"],
  });
  const doc = { id: 1 };
  const skipped = () => makeReq({ context: { skipRevalidate: true } });

  for (const [req, slug] of [
    [skipped(), undefined],
    [makeReq(), "other"],
  ]) {
    const deleted = await afterDelete[0]({
      doc,
      req,
      collection: { slug: slug ?? "products" },
    });
    const changed = await afterChange[0]({
      doc,
      previousDoc: {},
      req,
      global: { slug: slug ?? "settings" },
    });

    assert.equal(deleted, doc);
    assert.equal(changed, doc);
  }

  await revalidator.flush();
  assert.deepEqual(calls, []);
});

test("rules throwing returns doc without throwing and logs error", async () => {
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const { afterChange } = revalidator.hooks("products", {
    tags: () => {
      throw new Error("boom");
    },
  });

  const doc = { id: 1, slug: "a" };
  const returned = await afterChange[0]({
    doc,
    previousDoc: {},
    operation: "create",
    req: makeReq(),
    collection: { slug: "products" },
  });

  assert.equal(returned, doc);
  await revalidator.flush();
  assert.equal(calls.length, 0);
  assert.ok(entries.some((e) => e.level === "error" && e.event));
});

test("afterChange and afterDelete return doc", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange, afterDelete } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const doc = { id: 1, slug: "a" };
  const afterChangeResult = await afterChange[0]({
    doc,
    previousDoc: {},
    operation: "create",
    req: makeReq(),
    collection: { slug: "products" },
  });
  const afterDeleteResult = await afterDelete[0]({
    doc,
    id: 1,
    req: makeReq(),
    collection: { slug: "products" },
  });

  assert.equal(afterChangeResult, doc);
  assert.equal(afterDeleteResult, doc);
  await revalidator.flush();
  assert.equal(calls.length, 2);
});

test("rename sends both new and old tags", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  await afterChange[0]({
    doc: { id: 1, slug: "b", _status: "published" },
    previousDoc: { id: 1, slug: "a", _status: "published" },
    operation: "update",
    req: makeReq(),
    collection: { slug: "products" },
  });

  await revalidator.flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    tags: ["p:b", "p:a"],
    paths: [],
    expire: ["p:a"],
  });
});

test("locales passed to rules reflect localization config and req.locale", async () => {
  const seen = [];
  const { revalidator } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ locale, locales }) => {
      seen.push({ locale, locales });
      return ["ok"];
    },
  });

  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req: makeReq({
      payload: {
        config: {
          localization: {
            localeCodes: ["fa", "en"],
            defaultLocale: "fa",
          },
        },
        db: { findOne: async () => null },
      },
    }),
    collection: { slug: "products" },
  });

  await afterChange[0]({
    doc: { id: 2, slug: "b" },
    previousDoc: {},
    operation: "create",
    req: makeReq(),
    collection: { slug: "products" },
  });

  assert.deepEqual(seen, [
    { locale: "fa", locales: ["fa", "en"] },
    { locale: null, locales: [] },
  ]);
});

test("enabled false hooks return doc and do not invoke rules", async () => {
  let ruleCalls = 0;
  const { revalidator, calls } = createTestRevalidator({ enabled: false });
  const { afterChange, afterDelete } = revalidator.hooks("products", {
    tags: () => {
      ruleCalls += 1;
      return ["x"];
    },
  });
  const { afterChange: globalAfterChange } = revalidator.globalHooks(
    "settings",
    {
      tags: () => {
        ruleCalls += 1;
        return ["y"];
      },
    },
  );

  const doc = { id: 1, slug: "a" };
  assert.equal(
    await afterChange[0]({
      doc,
      previousDoc: {},
      operation: "create",
      req: makeReq(),
      collection: { slug: "products" },
    }),
    doc,
  );
  assert.equal(
    await afterDelete[0]({
      doc,
      id: 1,
      req: makeReq(),
      collection: { slug: "products" },
    }),
    doc,
  );
  assert.equal(
    await globalAfterChange[0]({
      doc,
      previousDoc: {},
      req: makeReq(),
      global: { slug: "settings" },
    }),
    doc,
  );

  await revalidator.flush();
  assert.equal(ruleCalls, 0);
  assert.equal(calls.length, 0);
});

test("globalHooks flushes through the same batcher path", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.globalHooks("settings", {
    tags: () => ["settings"],
  });

  const doc = { title: "Site" };
  const returned = await afterChange[0]({
    doc,
    previousDoc: { title: "Old" },
    req: makeReq(),
    global: { slug: "settings" },
  });

  assert.equal(returned, doc);
  await revalidator.flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { tags: ["settings"], paths: [] });
});

test("F1: replacing req.transactionID starts a new batch without merging", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const req = makeReq({ transactionID: "tx1" });

  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  req.transactionID = "tx2";

  await afterChange[0]({
    doc: { id: 2, slug: "b" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { tags: ["p:a"], paths: [] });

  delete req.transactionID;
  await revalidator.flush();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { tags: ["p:b"], paths: [] });
});

test("F2: flush() bounds unawaited send() by the 5000ms wait cap", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { logger, entries } = createTestLogger();
  const revalidator = createRevalidatorWith(
    { url: "http://test.invalid", logger },
    () => new Promise(() => {}),
  );

  void revalidator.send({ tags: ["products"] }).catch(() => {});

  const elapsed = await timeFlush(t, revalidator);

  assert.ok(elapsed >= 4900, `Expected elapsed >= 4900ms, got ${elapsed}ms`);
  assert.ok(elapsed < 7000, `Expected elapsed < 7000ms, got ${elapsed}ms`);
  assert.deepEqual(
    entries.filter(({ level }) => level === "warn").map(({ event }) => event),
    ["revalidate.flush.timeout"],
  );
});

test("K1: hook batch logs failed chunk and flushes remaining chunks", async () => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    requests.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    res.writeHead(requests.length === 1 ? 401 : 200);
    res.end("{}");
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  const { logger, entries } = createTestLogger();
  const revalidator = createRevalidator({
    url: `http://127.0.0.1:${port}`,
    retries: 2,
    logger,
  });

  try {
    const tags = Array.from({ length: 120 }, (_, i) => `tag:${i}`);
    const { afterChange } = revalidator.hooks("products", {
      tags: () => tags,
    });

    await afterChange[0]({
      doc: { id: 1, slug: "a" },
      previousDoc: {},
      operation: "create",
      req: makeReq(),
      collection: { slug: "products" },
    });

    await revalidator.flush();

    assert.equal(requests.length, 3);
    assert.deepEqual(
      requests.map((r) => r.tags.length),
      [50, 50, 20],
    );

    const batchFailures = entries.filter(
      (e) =>
        e.event === "revalidate.request.failed" && e.collection === "products",
    );
    assert.equal(batchFailures.length, 1);
    assert.equal(batchFailures[0].tagCount, 50);
    assert.equal(batchFailures[0].pathCount, 0);

    const sent = entries.filter((e) => e.event === "revalidate.request.sent");
    assert.equal(sent.length, 2);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("L1: hook batch whose single chunk gets 401 logs revalidate.request.failed once with collection", async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(401);
    res.end("{}");
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  const { logger, entries } = createTestLogger();
  const revalidator = createRevalidator({
    url: `http://127.0.0.1:${port}`,
    retries: 2,
    logger,
  });

  try {
    const { afterChange } = revalidator.hooks("products", {
      tags: ({ doc }) => [`p:${doc.slug}`],
    });

    await afterChange[0]({
      doc: { id: 1, slug: "a" },
      previousDoc: {},
      operation: "create",
      req: makeReq(),
      collection: { slug: "products" },
    });

    await revalidator.flush();

    const failed = entries.filter(
      (e) => e.event === "revalidate.request.failed",
    );
    assert.equal(failed.length, 1);
    assert.equal(failed[0].collection, "products");
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("M1: merging two collection docs keeps collection and drops id", async () => {
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  const req = makeReq({ transactionID: "tx-m1-docs" });
  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });
  await afterChange[0]({
    doc: { id: 2, slug: "b" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });

  delete req.transactionID;
  await revalidator.flush();

  assert.equal(calls.length, 1);
  const flushed = entries.find((e) => e.event === "revalidate.batch.flushed");
  assert.ok(flushed, "Expected revalidate.batch.flushed log");
  assert.equal(flushed.collection, "products");
  assert.equal("id" in flushed, false);
});

test("M1: merging collection hook and global hook drops collection, global, and id", async () => {
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const { afterChange: productAfterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });
  const { afterChange: globalAfterChange } = revalidator.globalHooks(
    "settings",
    {
      tags: () => ["settings"],
    },
  );

  const req = makeReq({ transactionID: "tx-m1-mixed" });
  await productAfterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });
  await globalAfterChange[0]({
    doc: { title: "Site" },
    previousDoc: {},
    req,
    global: { slug: "settings" },
  });

  delete req.transactionID;
  await revalidator.flush();

  assert.equal(calls.length, 1);
  const flushed = entries.find((e) => e.event === "revalidate.batch.flushed");
  assert.ok(flushed, "Expected revalidate.batch.flushed log");
  assert.equal("collection" in flushed, false);
  assert.equal("global" in flushed, false);
  assert.equal("id" in flushed, false);
});

async function setupCommitAware() {
  const payload = await makeCommitAwarePayload();
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => ["p:" + doc.slug],
  });
  const req = makeReq({ transactionID: "tx-1", payload });
  const change = (slug) =>
    afterChange[0]({
      doc: { id: 1, slug },
      previousDoc: {},
      operation: "create",
      req,
      collection: { slug: "products" },
    });

  return { payload, entries, revalidator, calls, change };
}

test("with afterCommitPlugin the batch is sent on commit", async () => {
  const { payload, revalidator, calls, change } = await setupCommitAware();

  await change("a");
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(calls.length, 0);

  await payload.db.commitTransaction("tx-1");
  await revalidator.flush();
  assert.deepEqual(calls, [{ tags: ["p:a"], paths: [] }]);
});

test("with afterCommitPlugin a rollback sends nothing and does not block flush", async () => {
  const { payload, entries, revalidator, calls, change } =
    await setupCommitAware();

  await change("a");
  await payload.db.rollbackTransaction("tx-1");

  const started = Date.now();
  await revalidator.flush();
  assert.ok(Date.now() - started < 500);
  assert.equal(calls.length, 0);
  assert.ok(!entries.some((e) => e.event === "revalidate.batch.dropped"));
});

test("with afterCommitPlugin a transaction longer than the wait cap still sends", async () => {
  const { payload, entries, revalidator, calls, change } =
    await setupCommitAware();

  await change("a");
  await new Promise((resolve) => setTimeout(resolve, 5200));
  await payload.db.commitTransaction("tx-1");
  await revalidator.flush();
  assert.equal(calls.length, 1);
  assert.ok(!entries.some((e) => e.event === "revalidate.batch.dropped"));
});

test("with afterCommitPlugin two hooks in one transaction send one merged batch", async () => {
  const { payload, revalidator, calls, change } = await setupCommitAware();

  await change("a");
  await change("b");
  await payload.db.commitTransaction("tx-1");
  await revalidator.flush();
  assert.deepEqual(calls, [{ tags: ["p:a", "p:b"], paths: [] }]);
});

test("with afterCommitPlugin a rejected transaction id promise still sends once", async () => {
  const payload = await makeCommitAwarePayload();
  const { logger } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => ["p:" + doc.slug],
  });
  const transactionID = Promise.reject(new Error("begin failed"));
  transactionID.catch(() => {});
  const req = makeReq({ transactionID, payload });

  await afterChange[0]({
    doc: { id: 1, slug: "a" },
    previousDoc: {},
    operation: "create",
    req,
    collection: { slug: "products" },
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  await revalidator.flush();
  assert.deepEqual(calls, [{ tags: ["p:a"], paths: [] }]);
});

test("a hook warns about a document without _status only when the collection has drafts", async () => {
  for (const [drafts, expected] of [
    [{ autosave: false }, [["_status"], ["_status"]]],
    [false, []],
  ]) {
    const { logger, entries } = createTestLogger();
    const { revalidator } = createTestRevalidator({ logger });
    const { afterChange, afterDelete } = revalidator.hooks("products", {
      tags: ({ doc }) => ["p:" + doc.slug],
    });
    const write = {
      doc: { id: 1, slug: "a" },
      previousDoc: { id: 1, slug: "a" },
      operation: "update",
      req: makeReq(),
      collection: { slug: "products", versions: { drafts, maxPerDoc: 0 } },
    };

    await afterChange[0](write);
    await afterDelete[0](write);
    await revalidator.flush();
    assert.deepEqual(
      entries
        .filter((e) => e.event === "revalidate.document.stripped")
        .map(({ missing }) => missing),
      expected,
    );
  }
});

test("a hook warns about a document without the key slug, and not about one whose locale has no slug", async () => {
  for (const [doc, expected] of [
    [{ id: 1 }, [["slug"]]],
    [{ id: 1, slug: undefined }, []],
  ]) {
    const { logger, entries } = createTestLogger();
    const { revalidator } = createTestRevalidator({ logger });

    await revalidator.hooks("products", { tags: ["products"] }).afterChange[0]({
      doc,
      previousDoc: { id: 1, slug: "a" },
      operation: "update",
      req: makeReq(),
      collection: { slug: "products" },
    });
    await revalidator.flush();
    assert.deepEqual(
      entries
        .filter((e) => e.event === "revalidate.document.stripped")
        .map(({ missing }) => missing),
      expected,
    );
  }
});

test("only the previous document of a restored version is flattened to the locale of the request", async () => {
  const restore = async (overrides, context = { isRestoringVersion: true }) => {
    const { revalidator, calls } = createTestRevalidator();
    const req = makeReq({ context, ...overrides });
    req.payload.config = {
      localization: { localeCodes: ["fa", "en"], defaultLocale: "fa" },
    };
    const tag = ({ slug }) =>
      typeof slug === "string" ? `p:${slug}` : `p:${Object.keys(slug).join("-")}`;
    const { afterChange } = revalidator.hooks("products", {
      tags: ({ doc }) => [tag(doc)],
    });

    await afterChange[0]({
      doc: { id: 1, slug: "new" },
      previousDoc: { id: 1, slug: { fa: "a", en: "b" } },
      operation: "update",
      req,
      collection: {
        slug: "products",
        flattenedFields: [{ name: "slug", type: "text", localized: true }],
      },
    });
    await revalidator.flush();

    return calls[0].tags;
  };

  assert.deepEqual(await restore({ locale: "en" }), ["p:new", "p:b"]);
  assert.deepEqual(await restore({}), ["p:new", "p:a"]);
  assert.deepEqual(await restore({ locale: "all" }), ["p:new", "p:fa-en"]);
  assert.deepEqual(await restore({ locale: "en" }, {}), ["p:new", "p:fa-en"]);
});

test("the document of a restored global is read from the version row, unless the global has a field `version`", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.globalHooks("app", {
    tags: ({ doc }) => [doc.version ? "own-field" : `row:${doc.major}`],
  });
  const doc = { version: { major: 2 } };

  for (const flattenedFields of [[{ name: "version" }], [{ name: "major" }]]) {
    const result = await afterChange[0]({
      doc,
      previousDoc: {},
      req: makeReq({ context: { isRestoringVersion: true } }),
      global: { slug: "app", flattenedFields },
    });

    assert.equal(result, doc);
    await revalidator.flush();
  }

  assert.deepEqual(
    calls.map(({ tags }) => tags),
    [["own-field"], ["row:2"]],
  );
});

test("a hanging web app holds up neither the commit nor the next save", async () => {
  let requests = 0;
  // Accepts connections and never answers.
  const server = http.createServer(() => {
    requests += 1;
  });
  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const payload = await makeCommitAwarePayload();
  const { logger, entries } = createTestLogger();
  const revalidator = createRevalidator({
    url: `http://127.0.0.1:${server.address().port}`,
    timeoutMs: 60_000,
    retries: 0,
    retryForMs: 0,
    logger,
  });
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  try {
    for (let i = 0; i < 10; i += 1) {
      await afterChange[0]({
        doc: { id: i, slug: `s${i}` },
        previousDoc: {},
        operation: "create",
        req: makeReq({ transactionID: `tx-${i}`, payload }),
        collection: { slug: "products" },
      });
      // Would not resolve if the commit waited for the web app.
      await payload.db.commitTransaction(`tx-${i}`);
    }
    if (requests === 0) {
      await once(server, "request");
    }

    assert.equal(await revalidator.flush({ timeoutMs: 50 }), false);
    assert.equal(requests, 1);
    assert.deepEqual(
      entries.map(({ event }) => event),
      ["revalidate.flush.timeout"],
    );
  } finally {
    const closed = new Promise((resolve) => server.close(resolve));

    // Ends the open request, so the lane gives up and stops.
    server.closeAllConnections();
    await revalidator.flush();
    await closed;
  }
});

test("flush gives true when all is delivered and false when a batch was given up meanwhile", async () => {
  let outcome = { status: "sent" };
  const { logger } = createTestLogger();
  const revalidator = createRevalidatorWith(
    { url: "http://test.invalid", logger },
    async () => outcome,
  );

  assert.equal(await revalidator.flush(), true);

  revalidator.enqueue(makeReq(), { tags: ["a"] });
  assert.equal(await revalidator.flush(), true);

  outcome = { status: "failed", error: new Error("refused") };
  revalidator.enqueue(makeReq(), { tags: ["a"] });
  assert.equal(await revalidator.flush(), false);
  // It tells what happened during the call, and not before it.
  assert.equal(await revalidator.flush(), true);

  void revalidator.send({ tags: ["a"] }).catch(() => {});
  assert.equal(await revalidator.flush(), false);

  assert.equal(
    await createRevalidator({ url: undefined, enabled: false }).flush(),
    true,
  );
});

test("flush gives false when a batch is dropped at the wait cap meanwhile", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const results = [];

  revalidator.enqueue(makeReq({ transactionID: "tx-stuck" }), { tags: ["a"] });
  void revalidator
    .flush({ timeoutMs: 20_000 })
    .then((result) => results.push(result));
  await advance(t, 5100);

  assert.deepEqual(results, [false]);
  assert.deepEqual(calls, []);
  assert.deepEqual(
    entries.map(({ event, reason }) => [event, reason]),
    [["revalidate.batch.dropped", "transaction_open"]],
  );
});

test("a batch keeps the trace ID of the save, also after a wait for the transaction", async () => {
  const { logger, entries } = createTestLogger();
  const contexts = [];
  const revalidator = createRevalidatorWith(
    { url: "http://test.invalid", logger },
    async () => {
      contexts.push(getLogContext());

      return { status: "sent" };
    },
  );
  const payload = await makeCommitAwarePayload();
  const polled = makeReq({ transactionID: "tx-1" });
  const committed = makeReq({ transactionID: "tx-2", payload });

  withLogContext({ traceId: "trace-polled", userId: "u1" }, () =>
    revalidator.enqueue(polled, { tags: ["a"] }),
  );
  delete polled.transactionID;
  await revalidator.flush();

  for (const traceId of ["trace-first", "trace-second"]) {
    withLogContext({ traceId }, () =>
      revalidator.enqueue(committed, { tags: [traceId] }),
    );
  }
  await withLogContext({ traceId: "trace-of-the-commit" }, () =>
    payload.db.commitTransaction("tx-2"),
  );
  await revalidator.flush();

  assert.deepEqual(contexts, [
    { traceId: "trace-polled" },
    { traceId: "trace-first" },
  ]);
  assert.deepEqual(
    entries.map(({ event, traceId, traceIds }) => [event, traceId, traceIds]),
    [
      ["revalidate.batch.flushed", "trace-polled", undefined],
      [
        "revalidate.batch.flushed",
        "trace-first",
        ["trace-first", "trace-second"],
      ],
    ],
  );
});
