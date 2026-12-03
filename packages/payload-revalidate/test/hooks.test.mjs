import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { afterCommitPlugin } from "@nexload-sdk/payload-hooks";

import { createRevalidator } from "../dist/index.mjs";
import { createTestRevalidator } from "../dist/testing.mjs";

function makeReq(overrides = {}) {
  return {
    transactionID: undefined,
    context: {},
    payload: {
      config: { localization: false },
      db: {
        findOne: async () => null,
        findGlobal: async () => null,
      },
    },
    ...overrides,
  };
}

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

test("wait cap drops batch after ~5000ms when transaction stays open", async () => {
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

  const start = Date.now();
  await revalidator.flush();
  const elapsed = Date.now() - start;

  assert.ok(elapsed >= 4900, `Expected elapsed >= 4900ms, got ${elapsed}ms`);
  assert.ok(elapsed < 7000, `Expected elapsed < 7000ms, got ${elapsed}ms`);
  assert.equal(calls.length, 0);
  assert.ok(entries.some((e) => e.event === "revalidate.flush.timeout"));
  assert.ok(!entries.some((e) => e.event === "revalidate.batch.dropped"));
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
  assert.deepEqual(calls[0], { tags: ["p:b", "p:a"], paths: [] });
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

test("F2: flush() bounds unawaited send() by the 5000ms wait cap", async () => {
  const server = http.createServer(() => {
    // Intentionally never respond.
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();
  const { logger, entries } = createTestLogger();
  const revalidator = createRevalidator({
    url: `http://127.0.0.1:${port}`,
    timeoutMs: 20000,
    retries: 0,
    logger,
  });

  try {
    void revalidator.send({ tags: ["products"] }).catch(() => {});

    const start = Date.now();
    await revalidator.flush();
    const elapsed = Date.now() - start;

    assert.ok(elapsed >= 4900, `Expected elapsed >= 4900ms, got ${elapsed}ms`);
    assert.ok(elapsed < 7000, `Expected elapsed < 7000ms, got ${elapsed}ms`);
    assert.ok(
      entries.some((entry) => entry.level === "warn"),
      "Expected a warn log entry on flush timeout",
    );
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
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

async function makeCommitAwarePayload() {
  const payload = {
    config: { localization: false },
    db: {
      findOne: async () => null,
      findGlobal: async () => null,
      commitTransaction: async () => {},
      rollbackTransaction: async () => {},
    },
  };

  await afterCommitPlugin()({}).onInit(payload);

  return payload;
}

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
