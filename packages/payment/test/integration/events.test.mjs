import assert from "node:assert/strict";
import test from "node:test";

import { paid, setup } from "./verify-helpers.mjs";

const calls = [];
let failing = false;

const h = await setup({
  events: {
    onInvoicePaid: (event) => {
      calls.push(event);
      if (failing || event.payload?.poison) throw new Error("host handler exploded");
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

/** Events are redispatched only once their last change is over 60 s old: age one by backdating it. */
const backdate = (id) => {
  const old = new Date(Date.now() - 120_000).toISOString();

  // The db adapter writes `updatedAt` as given; the Local API would stamp it with now.
  return h.payload.db.updateOne({ collection: "payment-events", id, data: { createdAt: old, updatedAt: old }, returning: false });
};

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

  // The failed attempt bumped `updatedAt`: the event backs off until it is 60 s old again.
  await runRedispatchJob();
  assert.equal((await eventFor(invoiceId)).tries, 2);

  await backdate(event.id);
  failing = false;
  await runRedispatchJob();
  assert.ok((await eventFor(invoiceId)).dispatchedAt);
});

test("events that keep failing back off and cannot starve a healthy one", async () => {
  calls.length = 0;
  failing = false;

  for (let i = 0; i < 51; i += 1) {
    const poison = await h.payload.create({ collection: "payment-events", data: { name: "onInvoicePaid", payload: { poison: true }, tries: 1 }, depth: 0 });

    await backdate(poison.id);
  }

  const { attemptId, invoiceId } = await h.verifying();

  failing = true;
  await h.record(attemptId, paid());
  failing = false;

  const healthy = await eventFor(invoiceId);

  // Newer than every poison row, and fewer tries: only the tries ordering lets it into the batch of 50.
  await h.payload.db.updateOne({
    collection: "payment-events",
    id: healthy.id,
    data: { tries: 0, updatedAt: new Date(Date.now() - 120_000).toISOString() },
    returning: false,
  });

  await runRedispatchJob();

  assert.ok((await eventFor(invoiceId)).dispatchedAt);
});
