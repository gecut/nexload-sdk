import assert from "node:assert/strict";
import test from "node:test";

import { usesTransactions } from "./fixture.mjs";
import { money, paid, setup } from "./verify-helpers.mjs";

// Own process: a second Payload instance in one process does not get its schema pushed.
// SQLite runs without transactions here, so the conditional update must hold on its own. Postgres runs with them.
const c = await setup({ transactions: false });

test.after(() => c.destroy());

const items = [{ id: "sku-1", title: "Item", quantity: 1, unitPrice: money(1_000_000) }];
const wrong = paid(money(999_000));

const mismatches = async (invoiceId) => {
  const events = await c.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onAttemptFailed" } }] });

  return events.map((event) => event.payload).filter((payload) => payload.failureCode === "AMOUNT_MISMATCH");
};
const cancels = (attemptId) => c.count("payment-tasks", { and: [{ attempt: { equals: attemptId } }, { kind: { equals: "cancel" } }] });

test("the races run in transactions on Postgres", async () => {
  assert.equal(await usesTransactions(c.payload), process.env.NEXLOAD_TEST_DB === "postgres");
});

for (const isEnded of [true, false]) {
  test(`concurrent wrong-amount reports on an ${isEnded ? "ended" : "open"} attempt are recorded once`, async () => {
    for (let round = 0; round < 5; round += 1) {
      const { attemptId, invoiceId } = await c.verifying({ type: "mock-bnpl", items });

      if (isEnded) await c.payload.update({ collection: "payment-attempts", id: attemptId, data: { status: "expired" } });

      const results = await Promise.allSettled([c.record(attemptId, wrong), c.record(attemptId, wrong), c.record(attemptId, wrong)]);

      for (const result of results) assert.equal(result.status, "fulfilled", String(result.reason));
      assert.equal((await c.getAttempt(attemptId)).status, isEnded ? "expired" : "failed");
      assert.equal((await c.getAttempt(attemptId)).failureCode, "AMOUNT_MISMATCH");
      assert.deepEqual((await mismatches(invoiceId)).map((payload) => payload.cancelQueued), [true]);
      assert.equal(await c.count("payment-verifications", { attempt: { equals: attemptId } }), 1);
      assert.equal(await cancels(attemptId), 1);
    }
  });
}

test("a wrong amount beside the right one on an ended attempt never undoes the payment", async () => {
  for (let round = 0; round < 5; round += 1) {
    const { attemptId, invoiceId } = await c.verifying();

    await c.payload.update({ collection: "payment-attempts", id: attemptId, data: { status: "cancelled" } });

    const results = await Promise.allSettled([c.record(attemptId, wrong), c.record(attemptId, paid())]);

    for (const result of results) assert.equal(result.status, "fulfilled", String(result.reason));
    assert.equal((await c.getAttempt(attemptId)).status, "paid");
    assert.equal((await c.getInvoice(invoiceId)).status, "paid");
    assert.equal(await c.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] }), 1);
    assert.ok((await mismatches(invoiceId)).length <= 1);
  }
});
