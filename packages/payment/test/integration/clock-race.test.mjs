import assert from "node:assert/strict";
import test from "node:test";

import { getPayload } from "payload";

import { usesTransactions } from "./fixture.mjs";
import { setup } from "./verify-helpers.mjs";

// Own process: a second Payload instance in one process does not get its schema pushed.
// SQLite runs without transactions here, so each conditional update must hold on its own. Postgres runs with them.
const c = await setup({ transactions: false });

test.after(() => c.destroy());

/** The database of the instance that answers the operations; the router boots its own from the same config. */
const { db } = await getPayload({ config: c.payload.config });
const MINUTE = 60_000;
const retryable = { status: "retryable", failureCode: "PENDING" };

/** Runs `run` once, just before the operations end an attempt as `expired`. */
function beforeExpiry(run) {
  const { updateOne } = db;

  db.updateOne = async function (args) {
    if (args.collection === "payment-attempts" && args.data.status === "expired") {
      db.updateOne = updateOne;
      await run();
    }

    return updateOne.call(this, args);
  };

  return () => {
    const fired = db.updateOne === updateOne;

    db.updateOne = updateOne;
    assert.ok(fired, "the report tried to end the attempt");
  };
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

  await c.age(attempt.attemptId, 60 * MINUTE);

  let replayed;
  const settled = beforeExpiry(async () => {
    replayed = await c.replay(attempt);
  });

  await c.record(attempt.attemptId, retryable, { abandoned: true });
  settled();
  assert.equal(replayed.status, "redirected");
  assert.equal((await c.getAttempt(attempt.attemptId)).status, "redirected");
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
