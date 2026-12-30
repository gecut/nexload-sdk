import assert from "node:assert/strict";
import test from "node:test";

import { getPayload } from "payload";

import { usesTransactions } from "./fixture.mjs";
import { operationCode, paid, setup } from "./verify-helpers.mjs";

// Own process: a second Payload instance in one process does not get its schema pushed.
// SQLite runs without transactions here, so each conditional update must hold on its own. Postgres runs with them.
const c = await setup({ transactions: false });

test.after(() => c.destroy());

/** The database of the instance that answers the operations; the router boots its own from the same config. */
const { db } = await getPayload({ config: c.payload.config });
const MINUTE = 60_000;
const retryable = { status: "retryable", failureCode: "PENDING" };

/** Runs `run` once, just before the operations write an attempt with data that `matches`. */
function beforeUpdate(matches, run) {
  const { updateOne } = db;

  db.updateOne = async function (args) {
    if (args.collection === "payment-attempts" && matches(args.data)) {
      db.updateOne = updateOne;
      await run();
    }

    return updateOne.call(this, args);
  };

  return () => {
    const fired = db.updateOne === updateOne;

    db.updateOne = updateOne;
    assert.ok(fired, "the report tried to write the attempt");
  };
}

/** Runs `run` once, just after the operations wrote an attempt with data that `matches`, while the operation still runs. */
function afterUpdate(matches, run) {
  const { updateOne } = db;

  db.updateOne = async function (args) {
    const written = await updateOne.call(this, args);

    if (args.collection === "payment-attempts" && written && matches(args.data)) {
      db.updateOne = updateOne;
      await run();
    }

    return written;
  };

  return () => {
    const fired = db.updateOne === updateOne;

    db.updateOne = updateOne;
    assert.ok(fired, "the operation wrote the attempt");
  };
}

/** The statuses that the operations write to attempts while `run` runs, one entry per write. */
async function statusWrites(run) {
  const { updateOne } = db;
  const written = [];

  db.updateOne = function (args) {
    if (args.collection === "payment-attempts" && "status" in args.data) written.push(args.data.status);

    return updateOne.call(this, args);
  };
  try {
    await run();
  } finally {
    db.updateOne = updateOne;
  }

  return written;
}

const beforeExpiry = (run) => beforeUpdate((data) => data.status === "expired", run);
const beforeReference = (run) => beforeUpdate((data) => "providerRef" in data && !("status" in data), run);
const beforePaid = (run) => beforeUpdate((data) => data.status === "paid", run);
const beforeReschedule = (run) => beforeUpdate((data) => "reconcileTries" in data, run);

/** Gives an attempt the clock of one that was asked about for hours, and makes it due. */
const growClock = (attemptId) => c.setColumns("payment-attempts", attemptId, { reconcileTries: 9, nextReconcileAt: new Date(Date.now() - 1_000).toISOString() });

/** Asserts that the next question is at most `ms` away and that the delay starts from the beginning. */
async function assertFreshClock(attemptId, ms) {
  const attempt = await c.getAttempt(attemptId);

  assert.equal(attempt.reconcileTries, 0);
  assert.ok(Date.parse(attempt.nextReconcileAt) <= Date.now() + ms, `next question at ${attempt.nextReconcileAt}`);
}

test("the races run in transactions on Postgres", async () => {
  assert.equal(await usesTransactions(c.payload), process.env.NEXLOAD_TEST_DB === "postgres");
});

test("retryable works without adapter transactions", async () => {
  const { attemptId } = await c.verifying();

  assert.equal((await c.record(attemptId, { ...retryable, providerRef: { a: 1 } })).attemptStatus, "verifying");

  const attempt = await c.getAttempt(attemptId);

  assert.ok(attempt.nextReconcileAt);
  assert.deepEqual(attempt.providerRef, { a: 1 });
});

test("a customer who is sent back to the provider never holds an ended attempt", async () => {
  for (let round = 0; round < 10; round += 1) {
    const attempt = await c.redirected();

    await c.age(attempt.attemptId, 60 * MINUTE);

    const [replayed, recorded] = await Promise.all([c.replay(attempt), c.record(attempt.attemptId, retryable, { abandoned: true })]);
    const { status } = await c.getAttempt(attempt.attemptId);

    assert.ok(["redirected", "expired"].includes(status), status);
    assert.equal(recorded.attemptStatus, status);
    // The API gives out the redirect of a `redirected` answer only.
    if (replayed.status === "redirected") assert.equal(status, "redirected", `round ${round}`);
  }
});

test("a replay between the read and the end of an abandoned attempt keeps it open", async () => {
  const attempt = await c.redirected();

  await c.age(attempt.attemptId, 600 * MINUTE);
  await growClock(attempt.attemptId);

  let replayed;
  const settled = beforeExpiry(async () => {
    replayed = await c.replay(attempt);
  });

  await c.record(attempt.attemptId, retryable, { abandoned: true });
  settled();
  assert.equal(replayed.status, "redirected");
  assert.equal((await c.getAttempt(attempt.attemptId)).status, "redirected");
  await assertFreshClock(attempt.attemptId, 0);
});

test("a report that read the attempt before a replay does not put off the next question", async () => {
  const attempt = await c.redirected();

  await c.age(attempt.attemptId, 600 * MINUTE);
  await growClock(attempt.attemptId);

  const settled = beforeReschedule(() => c.replay(attempt));

  await c.record(attempt.attemptId, retryable);
  settled();
  assert.equal((await c.getAttempt(attempt.attemptId)).status, "redirected");
  await assertFreshClock(attempt.attemptId, 0);
});

test("a report that read the attempt before a callback does not put off the next question", async () => {
  const verifying = await c.verifying();
  const ended = await c.verifying();

  await c.record(ended.attemptId, { status: "cancelled" });
  for (const { attemptId } of [verifying, ended]) {
    const { status } = await c.getAttempt(attemptId);

    await c.age(attemptId, 600 * MINUTE);
    await growClock(attemptId);

    const settled = beforeReschedule(() => c.begin(attemptId));

    await c.record(attemptId, retryable);
    settled();
    assert.equal((await c.getAttempt(attemptId)).status, status);
    await assertFreshClock(attemptId, MINUTE);
  }
});

test("a callback that read the attempt before a report still brings the next question forward", async () => {
  const { attemptId } = await c.verifying();

  await c.age(attemptId, 600 * MINUTE);
  await growClock(attemptId);

  const settled = beforeUpdate((data) => data.reconcileTries === 0, () => c.record(attemptId, retryable));

  await c.begin(attemptId);
  settled();
  await assertFreshClock(attemptId, MINUTE);
});

test("two reports at the same moment keep the references of both", { skip: process.env.NEXLOAD_TEST_DB !== "postgres" && "needs transactions" }, async () => {
  for (let round = 0; round < 10; round += 1) {
    const { attemptId } = await c.verifying({ providerRef: { a: 1 } });

    await Promise.all([
      c.record(attemptId, { ...retryable, providerRef: { b: 2 } }),
      c.record(attemptId, round % 2 === 0 ? { status: "failed", providerRef: { c: 3 } } : { ...paid(), providerRef: { c: 3 } }),
    ]);
    assert.deepEqual((await c.getAttempt(attemptId)).providerRef, { a: 1, b: 2, c: 3 }, `round ${round}`);
  }
});

// With transactions the first report holds the row, so no other report can come between its read and its write.
const withoutTransactions = { skip: process.env.NEXLOAD_TEST_DB === "postgres" && "the row is held" };

test("a report that read the attempt before a payment keeps the references of the payment", withoutTransactions, async () => {
  const payment = { payRef: "X", requiresDelivery: true };

  for (const stale of [retryable, { status: "failed" }, { status: "cancelled" }, paid()]) {
    const { attemptId, invoiceId } = await c.verifying({ type: "mock-deliver", providerRef: { a: 1 } });
    const settled = beforeReference(() => c.record(attemptId, { ...paid(), providerRef: payment }));
    const recorded = await c.record(attemptId, { ...stale, providerRef: { b: 2, payRef: "Y" } });

    settled();
    assert.equal(recorded.attemptStatus, "paid");
    assert.deepEqual((await c.getAttempt(attemptId)).providerRef, { a: 1, b: 2, ...payment }, stale.status);
    assert.equal((await c.getInvoice(invoiceId)).delivery.status, "pending");
  }
});

test("a report between the references and the claim of a payment does not replace the references of the payment", withoutTransactions, async () => {
  const payment = { payRef: "X", requiresDelivery: true };
  const { attemptId, invoiceId } = await c.verifying({ type: "mock-deliver", providerRef: { a: 1 } });
  const settled = beforePaid(() => c.record(attemptId, { ...retryable, providerRef: { b: 2, payRef: "Y", requiresDelivery: false } }));

  await c.record(attemptId, { ...paid(), providerRef: payment });
  settled();
  assert.deepEqual((await c.getAttempt(attemptId)).providerRef, { a: 1, b: 2, ...payment });
  assert.equal((await c.getInvoice(invoiceId)).delivery.status, "pending");
});

test("a payment stays recorded when another request was about to move its attempt", withoutTransactions, async (t) => {
  const payment = { payRef: "X" };
  const moves = [
    { name: "failed report", start: "verifying", to: "failed", run: (id) => c.record(id, { status: "failed" }) },
    { name: "cancelled report", start: "verifying", to: "cancelled", run: (id) => c.record(id, { status: "cancelled" }) },
    { name: "wrong amount", start: "verifying", to: "failed", run: (id) => c.record(id, paid({ amount: 5, unit: "IRR" })) },
    { name: "callback", start: "redirected", to: "verifying", run: (id) => c.begin(id) },
  ];

  for (const { name, start, to, run } of moves) {
    await t.test(name, async () => {
      const { attemptId, invoiceId } = await c[start]({ providerRef: { a: 1 } });
      const settled = afterUpdate((data) => data.status === to, () => c.record(attemptId, { ...paid(), providerRef: payment }));

      await run(attemptId);
      settled();

      const attempt = await c.getAttempt(attemptId);

      assert.equal(attempt.status, "paid");
      assert.deepEqual(attempt.providerRef, { a: 1, ...payment });
      assert.equal(attempt.nextReconcileAt ?? null, null);
      assert.equal((await c.getInvoice(invoiceId)).status, "paid");
      assert.equal(await c.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { outcome: { equals: "succeeded" } }] }), 1);
      assert.equal(await c.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] }), 1);
    });
  }
});

test("a failed start does not end an attempt that another start attached meanwhile", withoutTransactions, async () => {
  const { attemptId, invoiceId } = await c.created();
  const settled = beforeUpdate((data) => data.status === "failed", () => c.attach(attemptId));

  await assert.rejects(c.fail(attemptId, "GATEWAY_TIMEOUT"), operationCode("INVALID_TRANSITION"));
  settled();
  assert.equal((await c.getAttempt(attemptId)).status, "redirected");
  assert.equal(await c.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onAttemptFailed" } }] }), 0);
  await c.record(attemptId, paid());
  assert.equal((await c.getInvoice(invoiceId)).status, "paid");
});

test("every move of a gateway attempt that can meet a payment is one write", async () => {
  const redirected = await c.redirected();
  const failing = await c.created();
  const failed = await c.verifying();
  const cancelled = await c.verifying();

  assert.deepEqual(await statusWrites(() => c.begin(redirected.attemptId)), ["verifying"]);
  assert.deepEqual(await statusWrites(() => c.record(redirected.attemptId, paid())), ["paid"]);
  assert.deepEqual(await statusWrites(() => c.fail(failing.attemptId, "GATEWAY_TIMEOUT")), ["failed"]);
  assert.deepEqual(await statusWrites(() => c.record(failed.attemptId, { status: "failed" })), ["failed"]);
  assert.deepEqual(await statusWrites(() => c.record(cancelled.attemptId, { status: "cancelled" })), ["cancelled"]);
  // The first claim finds an ended attempt and changes nothing.
  assert.deepEqual(await statusWrites(() => c.record(failed.attemptId, paid())), ["paid", "paid"]);
  assert.equal((await c.getAttempt(failed.attemptId)).status, "paid");
});

test("two unfinished reports keep the references of both without transactions", withoutTransactions, async () => {
  const { attemptId } = await c.verifying({ providerRef: { a: 1 } });
  const settled = beforeReference(() => c.record(attemptId, { ...retryable, providerRef: { c: 3 } }));

  await c.record(attemptId, { ...retryable, providerRef: { b: 2 } });
  settled();
  assert.deepEqual((await c.getAttempt(attemptId)).providerRef, { a: 1, b: 2, c: 3 });

  for (let round = 0; round < 10; round += 1) {
    const { attemptId: raced } = await c.verifying({ providerRef: { a: 1 } });

    await Promise.all([1, 2, 3].map((n) => c.record(raced, { ...retryable, providerRef: { [`r${n}`]: n } })));
    assert.deepEqual((await c.getAttempt(raced)).providerRef, { a: 1, r1: 1, r2: 2, r3: 3 }, `round ${round}`);
  }
});

test("a callback between the read and the end of an abandoned attempt keeps it open", async () => {
  const attempt = await c.redirected();

  await c.age(attempt.attemptId, 60 * MINUTE);

  const settled = beforeExpiry(() => c.begin(attempt.attemptId));

  assert.equal((await c.record(attempt.attemptId, retryable, { abandoned: true })).attemptStatus, "verifying");
  settled();

  const stored = await c.getAttempt(attempt.attemptId);

  assert.equal(stored.status, "verifying");
  assert.equal(stored.nextReconcileAt ?? null, null, "the fresh clock of the callback stays");
});
