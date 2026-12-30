import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { runAfterCommit } from "@nexload-sdk/payload-hooks";

import { createTestRevalidator } from "../dist/testing.js";
import { advance } from "./clock.mjs";
import { makeCommitAwarePayload, makeReq } from "./fake-request.mjs";
import { importCopy } from "./import-copy.mjs";

/** Gives a function that runs the hook of a new product. */
function productHook(revalidator) {
  const { afterChange } = revalidator.hooks("products", {
    tags: ({ doc }) => [`p:${doc.slug}`],
  });

  return (req, slug) =>
    afterChange[0]({
      doc: { id: slug, slug },
      previousDoc: {},
      operation: "create",
      req,
      collection: { slug: "products" },
    });
}

/** A revalidator, its hook, and requests of the transaction `tx-1` with `afterCommitPlugin()`. */
async function setup(create = createTestRevalidator) {
  const payload = await makeCommitAwarePayload();
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = create({ logger });

  return {
    payload,
    entries,
    revalidator,
    calls,
    change: productHook(revalidator),
    newReq: (overrides) =>
      makeReq({ transactionID: "tx-1", payload, ...overrides }),
    commit: () => payload.db.commitTransaction("tx-1"),
    rollback: () => payload.db.rollbackTransaction("tx-1"),
  };
}

const eventsOf = (entries, event) => entries.filter((e) => e.event === event);

test("twenty request objects of one transaction give one batch", async () => {
  const { calls, change, commit, newReq, revalidator } = await setup();
  const slugs = Array.from({ length: 20 }, (_, i) => `s${i}`);

  for (const slug of slugs) {
    await change(newReq(), slug);
  }
  await commit();
  await revalidator.flush();

  assert.deepEqual(calls, [
    { tags: slugs.map((slug) => `p:${slug}`), paths: [] },
  ]);
});

test("a second transaction gets its own batch", async () => {
  const { calls, change, commit, newReq, payload, revalidator } = await setup();

  await change(newReq(), "a");
  await change(newReq({ transactionID: "tx-2" }), "b");
  await commit();
  await revalidator.flush();
  assert.deepEqual(calls, [{ tags: ["p:a"], paths: [] }]);

  await payload.db.commitTransaction("tx-2");
  await revalidator.flush();
  assert.deepEqual(calls[1], { tags: ["p:b"], paths: [] });
});

test("two loaded copies in one transaction both send their batch", async () => {
  const first = await importCopy("first");
  const second = await importCopy("second");
  assert.notEqual(first.createTestRevalidator, second.createTestRevalidator);

  const payload = await makeCommitAwarePayload();
  const req = makeReq({ transactionID: "tx-1", payload });
  const sent = [];

  // The first revalidator of each copy, so a name made from a counter would be the same in both.
  for (const [copy, slug] of [
    [first, "first"],
    [second, "second"],
  ]) {
    const { revalidator, calls } = copy.createTestRevalidator();
    await productHook(revalidator)(req, slug);
    sent.push({ revalidator, calls });
  }
  await payload.db.commitTransaction("tx-1");

  for (const { revalidator } of sent) {
    await revalidator.flush();
  }
  assert.deepEqual(
    sent.map(({ calls }) => calls),
    [
      [{ tags: ["p:first"], paths: [] }],
      [{ tags: ["p:second"], paths: [] }],
    ],
  );
});

test("two revalidators in one transaction each send their own batch", async () => {
  const { calls, change, commit, newReq, revalidator } = await setup();
  const other = createTestRevalidator();
  const req = newReq();

  await change(req, "a");
  await productHook(other.revalidator)(req, "b");
  await commit();
  await revalidator.flush();
  await other.revalidator.flush();

  assert.deepEqual(calls, [{ tags: ["p:a"], paths: [] }]);
  assert.deepEqual(other.calls, [{ tags: ["p:b"], paths: [] }]);
});

test("a hook that runs after the commit started still sends", async () => {
  const { calls, change, commit, newReq, revalidator } = await setup();
  const req = newReq();

  await change(req, "before");
  runAfterCommit(req, "nested write", async () => {
    await change(req, "after-1");
    await change(req, "after-2");
  });
  await commit();
  await revalidator.flush();

  assert.deepEqual(
    calls.flatMap(({ tags }) => tags),
    ["p:before", "p:after-1", "p:after-2"],
  );
});

test("a request can be collected after its commit and after its rollback", async () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc");

  for (const end of ["commit", "rollback"]) {
    const context = await setup();
    // In a function of its own, so that no variable of this test holds the request.
    const write = async () => {
      const req = context.newReq();
      await context.change(req, "a");

      return new WeakRef(req);
    };
    const ref = await write();

    await context[end]();
    await context.revalidator.flush();
    await setImmediate();
    gc();
    assert.equal(ref.deref(), undefined, end);
    assert.equal(context.calls.length, end === "commit" ? 1 : 0);
  }
});

test("without the plugin a second request object loses its batch after the cap, with a warning", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const change = productHook(revalidator);
  const outer = makeReq({ transactionID: "tx-1" });

  await change(outer, "outer");
  await change(makeReq({ transactionID: "tx-1" }), "nested");
  // Payload clears the ID of the request that it commits, and of no other one.
  delete outer.transactionID;
  await advance(t, 5000);
  assert.deepEqual(calls, [{ tags: ["p:outer"], paths: [] }]);
  assert.deepEqual(eventsOf(entries, "revalidate.batch.dropped"), []);

  await advance(t, 10);
  const dropped = eventsOf(entries, "revalidate.batch.dropped");
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].id, "nested");
  assert.equal(calls.length, 1);
});
