import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { runAfterCommit } from "@nexload-sdk/payload-hooks";

import { createRevalidatorWith } from "../dist/revalidator.js";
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

test("enqueue joins the batch of the hooks", async () => {
  const { calls, change, commit, newReq, revalidator } = await setup();

  await change(newReq(), "a");
  assert.equal(
    revalidator.enqueue(newReq(), {
      tags: ["products"],
      expire: ["p:gone"],
      paths: ["/shop"],
    }),
    undefined,
  );
  assert.deepEqual(calls, []);
  await commit();
  await revalidator.flush();

  assert.deepEqual(calls, [
    {
      tags: ["p:a", "products", "p:gone"],
      paths: [{ path: "/shop" }],
      expire: ["p:gone"],
    },
  ]);
});

test("enqueue does not hold up the commit", async () => {
  const batches = [];
  const { commit, newReq, revalidator } = await setup((options) => ({
    revalidator: createRevalidatorWith(
      { url: "http://test.invalid", ...options },
      (batch) => {
        batches.push(batch);

        return new Promise(() => {});
      },
    ),
  }));

  revalidator.enqueue(newReq(), { tags: ["products"] });
  await commit();

  assert.deepEqual(batches, [{ tags: ["products"], paths: [] }]);
});

test("a rolled-back enqueue sends nothing", async () => {
  const { calls, entries, newReq, revalidator, rollback } = await setup();

  revalidator.enqueue(newReq(), { tags: ["products"] });
  await rollback();
  await revalidator.flush();

  assert.deepEqual(calls, []);
  assert.deepEqual(entries, []);
});

test("enqueue without a transaction sends at once", async () => {
  const { calls, newReq, revalidator } = await setup();

  for (const req of [makeReq(), newReq({ transactionID: undefined })]) {
    calls.length = 0;
    revalidator.enqueue(req, { tags: ["products"] });
    await setImmediate();
    assert.deepEqual(calls, [{ tags: ["products"], paths: [] }]);
  }
});

test("flush waits for a batch whose request is still beginning its transaction", async () => {
  const { calls, newReq, revalidator } = await setup();

  // An adapter without transactions leaves a promise of `null` on the request. This one takes a few turns.
  const begin = async () => {
    for (let turn = 0; turn < 20; turn += 1) {
      await null;
    }

    return null;
  };

  revalidator.enqueue(newReq({ transactionID: begin() }), {
    tags: ["products"],
  });
  await revalidator.flush();

  assert.deepEqual(calls, [{ tags: ["products"], paths: [] }]);
});

test("enqueue drops an invalid target with revalidate.target.dropped and keeps the rest", async () => {
  const { calls, commit, entries, newReq, revalidator } = await setup();

  revalidator.enqueue(newReq(), {
    tags: ["ok", "not ok"],
    paths: ["no-slash", "/shop"],
  });
  await commit();
  await revalidator.flush();

  assert.deepEqual(calls, [{ tags: ["ok"], paths: [{ path: "/shop" }] }]);
  const dropped = eventsOf(entries, "revalidate.target.dropped");
  assert.equal(dropped.length, 1);
  assert.equal(dropped[0].level, "warn");
  assert.deepEqual(dropped[0].invalid, ["not ok", "no-slash"]);
});

test("enqueue drops an empty entry of any list and keeps the rest", async () => {
  const { calls, commit, entries, newReq, revalidator } = await setup();

  revalidator.enqueue(newReq(), {
    tags: ["ok", null],
    expire: ["gone", undefined],
    paths: [null, undefined, "/shop"],
  });
  await commit();
  await revalidator.flush();

  assert.deepEqual(calls, [
    { tags: ["ok", "gone"], paths: [{ path: "/shop" }], expire: ["gone"] },
  ]);
  assert.deepEqual(
    eventsOf(entries, "revalidate.target.dropped").map(({ invalid }) => invalid),
    [["null", "undefined", "null", "undefined"]],
  );
  assert.deepEqual(eventsOf(entries, "revalidate.enqueue.failed"), []);
});

test("enqueue logs an input that it cannot read and does not throw", async () => {
  const { calls, commit, entries, newReq, revalidator } = await setup();

  for (const targets of [undefined, { paths: 5 }]) {
    revalidator.enqueue(newReq(), targets);
  }
  revalidator.enqueue(newReq(), { tags: ["ok"] });
  await commit();
  await revalidator.flush();

  assert.deepEqual(calls, [{ tags: ["ok"], paths: [] }]);
  const failed = eventsOf(entries, "revalidate.enqueue.failed");
  assert.equal(failed.length, 2);
  assert.ok(failed.every(({ err, level }) => level === "error" && err));
});

test("enqueue does nothing with skipRevalidate and with enabled: false", async () => {
  const { calls, commit, entries, newReq, revalidator } = await setup();
  const disabled = createTestRevalidator({ enabled: false });

  revalidator.enqueue(newReq({ context: { skipRevalidate: true } }), {
    tags: ["products", "not ok"],
  });
  disabled.revalidator.enqueue(newReq(), { tags: ["products"] });
  await commit();
  await revalidator.flush();
  await disabled.revalidator.flush();

  assert.deepEqual(calls, []);
  assert.deepEqual(disabled.calls, []);
  assert.deepEqual(entries, []);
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
      context.revalidator.enqueue(req, { tags: ["products"] });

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
