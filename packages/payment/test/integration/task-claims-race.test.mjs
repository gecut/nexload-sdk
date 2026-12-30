import assert from "node:assert/strict";
import test from "node:test";

import { mockDescriptor } from "../../dist/index.js";
import { markDelivered } from "../../dist/payload/index.js";

import { usesTransactions } from "./fixture.mjs";
import { paid, setup } from "./verify-helpers.mjs";

// SQLite runs without transactions here, so each conditional update must hold on its own. Postgres runs with them.
const type = { ...mockDescriptor, type: "mock-deliver", capabilities: { ...mockDescriptor.capabilities, deliver: true } };
const h = await setup({ methodTypes: [type], transactions: false });

test.after(() => h.destroy());

const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const report = (body) => h.client.payment.reportTask(body, auth).then((r) => r.status);
const claim = () => h.client.payment.claimTasks({ limit: 50, leaseMs: 60_000 }, auth).then((r) => r.tasks.map((task) => task.taskId));

async function deliverTask() {
  const { attemptId, invoiceId } = await h.verifying({ type: "mock-deliver", providerRef: { requiresDelivery: true } });

  await h.record(attemptId, paid());
  await markDelivered(await h.req(), invoiceId, { deliveredAt: new Date(), invoiceNumber: "INV-1", products: ["Book"] });

  const [task] = await h.find("payment-tasks", { attempt: { equals: attemptId } });

  return { invoiceId, taskId: String(task.id) };
}

test("the races run in transactions on Postgres", async () => {
  assert.equal(await usesTransactions(h.payload), process.env.NEXLOAD_TEST_DB === "postgres");
});

test("two workers that claim at once get each task once", async () => {
  for (let round = 0; round < 3; round += 1) {
    const ids = [];

    for (let i = 0; i < 10; i += 1) ids.push((await deliverTask()).taskId);

    const [first, second] = await Promise.all([claim(), claim()]);

    assert.deepEqual([...first, ...second].sort(), [...ids].sort());

    for (const row of await h.find("payment-tasks", { id: { in: ids } })) assert.equal(row.claims, 1);
  }
});

test("a task that lost its last claim fails once, whoever sees it", async () => {
  for (let round = 0; round < 5; round += 1) {
    const { invoiceId, taskId } = await deliverTask();

    await h.setColumns("payment-tasks", taskId, { status: "claimed", claims: 20, claimedAt: new Date(Date.now() - 120_000).toISOString() });

    const claims = await Promise.all([claim(), claim(), claim()]);

    assert.equal(claims.flat().includes(taskId), false);
    assert.equal((await h.find("payment-tasks", { id: { equals: taskId } }))[0].status, "failed");
    assert.equal((await h.getInvoice(invoiceId)).delivery.status, "failed");
    assert.equal(await h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onTaskFailed" } }] }), 1);
  }
});

test("a last report against the end of a lost task: the report counts, or the task fails", async () => {
  for (let round = 0; round < 10; round += 1) {
    const { invoiceId, taskId } = await deliverTask();
    const claimedAt = new Date(Date.now() - 120_000).toISOString();

    await h.setColumns("payment-tasks", taskId, { status: "claimed", claims: 20, claimedAt });

    const late = () => report({ taskId, claimedAt, outcome: "retry", error: "PENDING", result: { refNumber: "R1" } });

    await Promise.all(round % 2 ? [claim(), late(), claim()] : [late(), claim(), claim()]);

    const [row] = await h.find("payment-tasks", { id: { equals: taskId } });
    const events = await h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onTaskFailed" } }] });
    const delivery = (await h.getInvoice(invoiceId)).delivery.status;

    if (row.polls > 0) assert.deepEqual([row.status, row.result, events, delivery], ["queued", { refNumber: "R1" }, 0, "queued"]);
    else assert.deepEqual([row.status, row.lastError, events, delivery], ["failed", "REPORT_MISSING", 1, "failed"]);
  }
});
