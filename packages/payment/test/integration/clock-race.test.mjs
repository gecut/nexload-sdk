import assert from "node:assert/strict";
import test from "node:test";

import { getPayload } from "payload";

import { isPostgres, usesTransactions } from "./fixture.mjs";
import { operationCode, paid, setup } from "./verify-helpers.mjs";

// Own process: a second Payload instance in one process does not get its schema pushed.
// Each operation is one transaction. On Postgres another one can commit between its read and its first write, and waits
// for the row after that. SQLite has one writer at a time, so there the other one always comes after it.
const c = await setup({ isSerial: true });

test.after(() => c.destroy());

/** The database of the instance that answers the operations; the router boots its own from the same config. */
const { db } = await getPayload({ config: c.payload.config });
const MINUTE = 60_000;
const retryable = { status: "retryable", failureCode: "PENDING" };

/**
 * Starts `run` once, just before the operations write an attempt with data that `matches`. On Postgres it also ends
 * there, unless the operation holds the row by then (`isHeld`). Returns a function that gives the result of `run`.
 */
function beforeUpdate(matches, run, { isHeld = !isPostgres } = {}) {
  const { updateOne } = db;
  let started;

  db.updateOne = async function (args) {
    if (args.collection === "payment-attempts" && matches(args.data)) {
      db.updateOne = updateOne;
      started = run();
      // Its failure is the failure of the test, once the operation has ended.
      started.catch(() => {});
      if (!isHeld) await started;
    }

    return updateOne.call(this, args);
  };

  return () => {
    db.updateOne = updateOne;
    assert.ok(started, "the report tried to write the attempt");

    return started;
  };
}

/** As `beforeUpdate`, just after the operations wrote an attempt with data that `matches`. The operation still runs and holds the row. */
function afterUpdate(matches, run) {
  const { updateOne } = db;
  let started;

  db.updateOne = async function (args) {
    const written = await updateOne.call(this, args);

    if (args.collection === "payment-attempts" && written && matches(args.data)) {
      db.updateOne = updateOne;
      started = run();
      started.catch(() => {});
    }

    return written;
  };

  return () => {
    db.updateOne = updateOne;
    assert.ok(started, "the operation wrote the attempt");

    return started;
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
const beforeReference = (run) => beforeUpdate((data) => "providerRef" in data && !("status" in data), run, { isHeld: true });
const beforePaid = (run) => beforeUpdate((data) => data.status === "paid", run, { isHeld: true });
const beforeReschedule = (run) => beforeUpdate((data) => "reconcileTries" in data, run);

/** Gives an attempt the clock of one that was asked about for hours, and makes it due. */
const growClock = (attemptId) => c.setColumns("payment-attempts", attemptId, { reconcileTries: 9, nextReconcileAt: new Date(Date.now() - 1_000).toISOString() });

/** Asserts that the next question is at most `ms` away and that the delay starts from the beginning. */
async function assertFreshClock(attemptId, ms) {
  const attempt = await c.getAttempt(attemptId);

  assert.equal(attempt.reconcileTries, 0);
  assert.ok(Date.parse(attempt.nextReconcileAt) <= Date.now() + ms, `next question at ${attempt.nextReconcileAt}`);
}

test("the races run in transactions", async () => {
  assert.equal(await usesTransactions(c.payload), true);
});

test("retryable keeps the attempt open and stores its references", async () => {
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

test("a replay between the read and the end of an abandoned attempt keeps it open, and one after the end gives no redirect", async () => {
  const attempt = await c.redirected();

  await c.age(attempt.attemptId, 600 * MINUTE);
  await growClock(attempt.attemptId);

  const settled = beforeExpiry(() => c.replay(attempt));

  await c.record(attempt.attemptId, retryable, { abandoned: true });

  const replayed = await settled();
  const { status } = await c.getAttempt(attempt.attemptId);

  if (isPostgres) {
    assert.deepEqual([replayed.status, status], ["redirected", "redirected"]);
    await assertFreshClock(attempt.attemptId, 0);
  } else {
    assert.deepEqual([replayed.status, replayed.redirect, status], ["expired", undefined, "expired"]);
  }
});

test("a report that read the attempt before a replay does not put off the next question", async () => {
  const attempt = await c.redirected();

  await c.age(attempt.attemptId, 600 * MINUTE);
  await growClock(attempt.attemptId);

  const settled = beforeReschedule(() => c.replay(attempt));

  await c.record(attempt.attemptId, retryable);
  await settled();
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
    await settled();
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
  await settled();
  if (isPostgres) await assertFreshClock(attemptId, MINUTE);
  // The report came after the callback, so it counts the first try of the new clock.
  else assert.equal((await c.getAttempt(attemptId)).reconcileTries, 1);
});

test("two reports at the same moment keep the references of both", async () => {
  for (let round = 0; round < 10; round += 1) {
    const { attemptId } = await c.verifying({ providerRef: { a: 1 } });

    await Promise.all([
      c.record(attemptId, { ...retryable, providerRef: { b: 2 } }),
      c.record(attemptId, round % 2 === 0 ? { status: "failed", providerRef: { c: 3 } } : { ...paid(), providerRef: { c: 3 } }),
    ]);
    assert.deepEqual((await c.getAttempt(attemptId)).providerRef, { a: 1, b: 2, c: 3 }, `round ${round}`);
  }
});

test("a report that read the attempt before a payment keeps the references of the payment", async () => {
  const payment = { payRef: "X", requiresDelivery: true };

  for (const stale of [retryable, { status: "failed" }, { status: "cancelled" }, paid()]) {
    const { attemptId, invoiceId } = await c.verifying({ type: "mock-deliver", providerRef: { a: 1 } });
    // The payment is not committed, so the report reads the open attempt and then waits for the payment.
    const settled = afterUpdate((data) => data.status === "paid", () => c.record(attemptId, { ...stale, providerRef: { b: 2, payRef: "Y" } }));

    await c.record(attemptId, { ...paid(), providerRef: payment });

    const recorded = await settled();

    assert.equal(recorded.attemptStatus, "paid");
    assert.deepEqual((await c.getAttempt(attemptId)).providerRef, { a: 1, b: 2, ...payment }, stale.status);
    assert.equal((await c.getInvoice(invoiceId)).delivery.status, "pending");
  }
});

test("a report between the references and the claim of a payment does not replace the references of the payment", async () => {
  const payment = { payRef: "X", requiresDelivery: true };
  const { attemptId, invoiceId } = await c.verifying({ type: "mock-deliver", providerRef: { a: 1 } });
  const settled = beforePaid(() => c.record(attemptId, { ...retryable, providerRef: { b: 2, payRef: "Y", requiresDelivery: false } }));

  await c.record(attemptId, { ...paid(), providerRef: payment });
  await settled();
  assert.deepEqual((await c.getAttempt(attemptId)).providerRef, { a: 1, b: 2, ...payment });
  assert.equal((await c.getInvoice(invoiceId)).delivery.status, "pending");
});

test("a payment stays recorded when another request was about to move its attempt", async (t) => {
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
      await settled();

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

test("a failed start does not end an attempt that another start attached meanwhile", async () => {
  const { attemptId, invoiceId } = await c.created();
  const settled = beforeUpdate((data) => data.status === "failed", () => c.attach(attemptId));
  const failing = c.fail(attemptId, "GATEWAY_TIMEOUT");

  if (!isPostgres) {
    // The attach waited for the failure, so no redirect leaves.
    assert.deepEqual(await failing, { status: "failed" });
    await assert.rejects(settled(), operationCode("INVALID_TRANSITION"));
    assert.equal((await c.getAttempt(attemptId)).redirect ?? null, null);

    return;
  }

  await assert.rejects(failing, operationCode("INVALID_TRANSITION"));
  await settled();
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

test("unfinished reports that come together keep the references of all", async () => {
  const { attemptId } = await c.verifying({ providerRef: { a: 1 } });
  const settled = beforeReference(() => c.record(attemptId, { ...retryable, providerRef: { c: 3 } }));

  await c.record(attemptId, { ...retryable, providerRef: { b: 2 } });
  await settled();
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
  const recorded = await c.record(attempt.attemptId, retryable, { abandoned: true });

  assert.equal((await settled()).state, "verify");

  const stored = await c.getAttempt(attempt.attemptId);

  if (!isPostgres) {
    // The callback came after the end. Its verify may find a payment, so the attempt is asked about again.
    assert.deepEqual([recorded.attemptStatus, stored.status], ["expired", "expired"]);
    assert.ok(stored.nextReconcileAt);

    return;
  }

  assert.equal(recorded.attemptStatus, "verifying");

  assert.equal(stored.status, "verifying");
  assert.equal(stored.nextReconcileAt ?? null, null, "the fresh clock of the callback stays");
});
