import assert from "node:assert/strict";
import test from "node:test";

import { usesTransactions } from "./fixture.mjs";
import { paid, setup } from "./verify-helpers.mjs";

// Own process: a second Payload instance in one process does not get its schema pushed.
// SQLite runs without transactions here (libsql fails concurrent ones with SQLITE_BUSY): the conditional updates and
// the unique `successKey` must hold on their own. Postgres runs with them, as in production, so there a losing update
// also waits for the lock of the winner's transaction.
const c = await setup({ transactions: false });

test.after(() => c.destroy());

const successRows = (attemptId) => c.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { successKey: { exists: true } }] });
const events = (invoiceId, name) => c.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });

test("the races run in transactions on Postgres", async () => {
  assert.equal(await usesTransactions(c.payload), process.env.NEXLOAD_TEST_DB === "postgres");
});

test("two concurrent successes → one successKey row, one event", async () => {
  // Callback and reconciler on one attempt, several rounds to vary the interleaving.
  for (let round = 0; round < 5; round += 1) {
    const { attemptId, invoiceId } = await c.verifying();
    const results = await Promise.allSettled([c.record(attemptId, paid()), c.record(attemptId, { ...paid(), status: "already-verified" })]);

    for (const result of results) {
      assert.equal(result.status, "fulfilled", String(result.reason));
      assert.equal(result.value.attemptStatus, "paid");
    }

    assert.equal(await successRows(attemptId), 1);
    assert.equal(await c.count("payment-verifications", { attempt: { equals: attemptId } }), 1);
    assert.equal(await events(invoiceId, "onInvoicePaid"), 1);
    assert.equal((await c.getInvoice(invoiceId)).status, "paid");
  }
});

test("a concurrent success and failure: the success is always recorded", async () => {
  for (let round = 0; round < 5; round += 1) {
    const { attemptId, invoiceId } = await c.verifying();
    const results = await Promise.allSettled([c.record(attemptId, paid()), c.record(attemptId, { status: "failed", failureCode: "GATEWAY_ERROR" })]);

    for (const result of results) assert.equal(result.status, "fulfilled", String(result.reason));
    assert.equal((await c.getAttempt(attemptId)).status, "paid");
    assert.equal((await c.getInvoice(invoiceId)).status, "paid");
    assert.equal(await successRows(attemptId), 1);
    assert.equal(await events(invoiceId, "onInvoicePaid"), 1);
  }
});

test("race where the failure wins the first claim → success still recorded", async () => {
  const { attemptId, invoiceId } = await c.verifying();
  const hooks = c.payload.collections["payment-attempts"].config.hooks;
  let armed = true;
  // The success request reads the attempt as `verifying`; before it claims, the failure commits.
  const failFirst = async ({ doc }) => {
    if (armed && String(doc.id) === attemptId) {
      armed = false;
      await c.record(attemptId, { status: "failed", failureCode: "GATEWAY_ERROR" });
    }

    return doc;
  };

  hooks.afterRead = [...(hooks.afterRead ?? []), failFirst];

  try {
    assert.deepEqual(await c.record(attemptId, paid()), { attemptStatus: "paid", invoiceStatus: "paid", invoiceId });
  } finally {
    hooks.afterRead = hooks.afterRead.filter((hook) => hook !== failFirst);
  }

  assert.equal(armed, false);
  assert.equal(await events(invoiceId, "onAttemptFailed"), 1);
  assert.equal(await successRows(attemptId), 1);
  assert.equal(await events(invoiceId, "onInvoicePaid"), 1);
  assert.equal(c.logs.some((entry) => entry.event === "payment.attempt.paid_after_end" && entry.attemptId === attemptId), true);
});
