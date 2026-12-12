import assert from "node:assert/strict";
import test from "node:test";

import { paid, setup } from "./verify-helpers.mjs";

const calls = [];
let failing = false;

const h = await setup({
  events: {
    onInvoicePaid: (event) => {
      calls.push(event);
      if (failing) throw new Error("host handler exploded");
    },
  },
});

test.after(() => h.destroy());

const eventFor = async (invoiceId) => {
  const [event] = await h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] });

  return event;
};

/** Runs the redispatch task through the Payload job queue, as a host scheduler would. */
async function runRedispatchJob() {
  await h.payload.jobs.queue({ task: "payment-redispatch-events", input: {} });
  await h.payload.jobs.run({ silent: true });
}

/** Events are redispatched only once older than 60 s: age one by backdating its creation. */
const backdate = (id) =>
  h.payload.update({ collection: "payment-events", id, data: { createdAt: new Date(Date.now() - 120_000).toISOString() }, depth: 0 });

test("handler is called once after commit and the event is marked dispatched", async () => {
  calls.length = 0;
  failing = false;

  const { attemptId, invoiceId } = await h.verifying();

  await h.record(attemptId, paid());

  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "onInvoicePaid");
  assert.equal(calls[0].invoiceId, String(invoiceId));

  const event = await eventFor(invoiceId);

  assert.ok(event.dispatchedAt);
  assert.equal(event.tries, 0);
  assert.equal(event.lastError ?? null, null);
});

test("a throwing handler leaves the invoice paid and the event undispatched, then the job redelivers", async () => {
  calls.length = 0;
  failing = true;

  const { attemptId, invoiceId } = await h.verifying();

  await h.record(attemptId, paid());

  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal(calls.length, 1);

  const failed = await eventFor(invoiceId);

  assert.equal(failed.dispatchedAt ?? null, null);
  assert.equal(failed.tries, 1);
  assert.equal(failed.lastError, "host handler exploded");

  // Younger than 60 s: the job leaves it alone.
  await runRedispatchJob();
  assert.equal(calls.length, 1);

  await backdate(failed.id);
  failing = false;
  await runRedispatchJob();

  assert.equal(calls.length, 2);

  const delivered = await eventFor(invoiceId);

  assert.ok(delivered.dispatchedAt);
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
});

test("the job records a failing redelivery and keeps the event for the next run", async () => {
  calls.length = 0;
  failing = true;

  const { attemptId, invoiceId } = await h.verifying();

  await h.record(attemptId, paid());

  const event = await eventFor(invoiceId);

  await backdate(event.id);
  await runRedispatchJob();

  const after = await eventFor(invoiceId);

  assert.equal(after.dispatchedAt ?? null, null);
  assert.equal(after.tries, 2);

  failing = false;
  await runRedispatchJob();
  assert.ok((await eventFor(invoiceId)).dispatchedAt);
});
