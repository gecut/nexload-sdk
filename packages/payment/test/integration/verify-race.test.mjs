import assert from "node:assert/strict";
import test from "node:test";

import { paid, setup } from "./verify-helpers.mjs";

// Own process: a second Payload instance in one process does not get its schema pushed.
// libsql fails concurrent transactions with SQLITE_BUSY, so this runs without them: the conditional
// updates and the unique `successKey` must hold on their own.
const c = await setup({ transactions: false });

test.after(() => c.destroy());

const successRows = (attemptId) => c.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { successKey: { exists: true } }] });
const events = (invoiceId, name) => c.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });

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

test("a concurrent success and failure leave one consistent outcome", async () => {
  for (let round = 0; round < 5; round += 1) {
    const { attemptId, invoiceId } = await c.verifying();
    const results = await Promise.allSettled([c.record(attemptId, paid()), c.record(attemptId, { status: "failed", failureCode: "GATEWAY_ERROR" })]);
    const attempt = await c.getAttempt(attemptId);
    const invoice = await c.getInvoice(invoiceId);

    assert.equal(await c.count("payment-verifications", { attempt: { equals: attemptId } }), 1);

    if (attempt.status === "paid") {
      // The success won; the failure report saw a settled attempt and changed nothing.
      assert.equal(results.every((result) => result.status === "fulfilled"), true);
      assert.equal(invoice.status, "paid");
      assert.equal(await successRows(attemptId), 1);
      assert.equal(await events(invoiceId, "onAttemptFailed"), 0);
    } else {
      // The failure won; the success is refused, never applied.
      assert.equal(attempt.status, "failed");
      assert.equal(invoice.status, "open");
      assert.equal(await successRows(attemptId), 0);
      assert.equal(await events(invoiceId, "onInvoicePaid"), 0);
    }
  }
});
