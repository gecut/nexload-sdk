import assert from "node:assert/strict";
import test from "node:test";

import { mockDescriptor } from "../../dist/index.js";

import { money, operationCode, paid, setup } from "./verify-helpers.mjs";

/** `mock`: manual refunds only. `mock-bnpl`: provider cancel and update. `mock-cancel`: provider cancel only. */
const bnpl = { ...mockDescriptor, type: "mock-bnpl", capabilities: { ...mockDescriptor.capabilities, cancel: true, update: true }, requiresItems: true };
const cancelOnly = { ...mockDescriptor, type: "mock-cancel", capabilities: { ...mockDescriptor.capabilities, cancel: true } };
const h = await setup({ methodTypes: [mockDescriptor, bnpl, cancelOnly] });

test.after(() => h.destroy());

const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const items = [
  { id: "a", title: "Item A", quantity: 2, unitPrice: money(300_000) },
  { id: "b", title: "Item B", quantity: 1, unitPrice: money(400_000) },
];

/** A paid invoice of 1,000,000 IRR. `adjustmentPercent` 3 makes the payable 1,030,000 IRR. */
async function paidInvoice({ type = "mock", adjustmentPercent = 0, withItems = false } = {}) {
  const payable = money(1_000_000 + adjustmentPercent * 10_000);
  const attempt = await h.verifying({ type, payable, methodData: { adjustmentPercent }, ...(withItems ? { items } : {}) });

  await h.record(attempt.attemptId, paid(payable));
  assert.equal((await h.getInvoice(attempt.invoiceId)).status, "paid");

  return attempt;
}

const refund = (invoiceId, body, user = h.admin) => h.adminPost("payment-invoices", "refund", invoiceId, user, body);
const eventsFor = (invoiceId, name) => h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });

test("three manual pro-rata refunds close exactly at paidAmount; a fourth is REFUND_EXCEEDS_PAID", async () => {
  const { invoiceId } = await paidInvoice({ adjustmentPercent: 3 });
  const totals = [];

  for (const [base, status] of [
    [333_333, "partially-refunded"],
    [333_333, "partially-refunded"],
    [333_334, "refunded"],
  ]) {
    const r = await refund(invoiceId, { baseAmount: money(base), reason: "Returned goods", mode: "manual" });

    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, "recorded");
    assert.equal(r.body.invoiceStatus, status);
    totals.push(r.body.amount.amount);
  }

  // 3% of 333,333 rounds to 10,000; the last refund closes the rest of 1,030,000.
  assert.deepEqual(totals, [343_333, 343_333, 343_334]);

  const invoice = await h.getInvoice(invoiceId);

  assert.equal(invoice.status, "refunded");
  assert.deepEqual(invoice.refundedAmount, invoice.paidAmount);

  const rows = await h.find("payment-refunds", { invoice: { equals: invoiceId } });

  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.kind === "manual" && row.status === "recorded" && String(row.recordedBy) === String(h.admin.id)));
  assert.equal((await eventsFor(invoiceId, "onInvoicePartiallyRefunded")).length, 2);
  assert.equal((await eventsFor(invoiceId, "onInvoiceRefunded")).length, 1);

  const fourth = await refund(invoiceId, { baseAmount: money(10), reason: "Again", mode: "manual" });

  assert.equal(fourth.status, 409);
  assert.equal(fourth.body.code, "REFUND_EXCEEDS_PAID");
  assert.equal((await h.find("payment-refunds", { invoice: { equals: invoiceId } })).length, 3);
});

test("a refund larger than the base is REFUND_EXCEEDS_PAID and writes nothing", async () => {
  const { invoiceId } = await paidInvoice();
  const r = await refund(invoiceId, { baseAmount: money(1_000_010), reason: "Too much", mode: "manual" });

  assert.equal(r.status, 409);
  assert.equal(r.body.code, "REFUND_EXCEEDS_PAID");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
});

test("refund needs a payment admin, a reason, a positive amount and a paid invoice", async () => {
  const { invoiceId } = await paidInvoice();
  const body = { baseAmount: money(100_000), reason: "x", mode: "manual" };

  assert.equal((await refund(invoiceId, body, h.owner)).status, 403);
  assert.equal((await refund(invoiceId, body, null)).status, 403);
  assert.equal((await refund(invoiceId, { ...body, reason: " " })).body.code, "INVALID_REASON");
  assert.equal((await refund(invoiceId, { ...body, baseAmount: money(0) })).body.code, "INVALID_AMOUNT");
  assert.equal((await refund(invoiceId, { ...body, mode: "other" })).body.code, "INVALID_MODE");
  assert.equal((await refund("999999", body)).status, 404);

  const open = await h.redirected();
  const r = await refund(open.invoiceId, body);

  assert.equal(r.status, 409);
  assert.equal(r.body.code, "INVALID_TRANSITION");
  assert.equal((await h.find("payment-refunds", { invoice: { equals: invoiceId } })).length, 0);
});

test("provider partial refund queues an update task carrying the remaining items and the new total", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const r = await refund(invoiceId, { baseAmount: money(300_000), reason: "One A returned", mode: "provider", items: [{ id: "a", quantity: 1 }] });

  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, "queued");
  assert.equal(r.body.invoiceStatus, "paid");

  const [row] = await h.find("payment-refunds", { invoice: { equals: invoiceId } });

  assert.equal(row.kind, "provider");
  assert.equal(row.status, "queued");

  const tasks = await h.find("payment-tasks", { attempt: { equals: attemptId } });

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].kind, "update");
  assert.equal(tasks[0].status, "queued");
  assert.equal(tasks[0].payload.refundId, String(row.id));
  assert.deepEqual(tasks[0].payload.amount, money(700_000));
  assert.deepEqual(
    tasks[0].payload.items.map(({ id, quantity }) => ({ id, quantity })),
    [
      { id: "a", quantity: 1 },
      { id: "b", quantity: 1 },
    ],
  );

  // Not refunded until the provider confirms.
  assert.equal((await h.getInvoice(invoiceId)).refundedAmount?.amount ?? null, null);
});

test("provider refund success applies the refund; a full provider refund queues cancel", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const partial = await refund(invoiceId, { baseAmount: money(400_000), reason: "B returned", mode: "provider", items: [{ id: "b", quantity: 1 }] });

  assert.equal(partial.status, 200, JSON.stringify(partial.body));

  // Queued refunds count against what is left: more than the rest is refused.
  const over = await refund(invoiceId, { baseAmount: money(600_010), reason: "x", mode: "manual" });

  assert.equal(over.body.code, "REFUND_EXCEEDS_PAID");

  const { tasks } = await h.client.payment.claimTasks({ limit: 50, leaseMs: 60_000 }, auth);
  const task = tasks.find((t) => t.attemptId === attemptId);

  assert.ok(task);
  assert.equal((await h.client.payment.reportTask({ taskId: task.taskId, claimedAt: task.claimedAt, outcome: "succeeded", result: { refNumber: "r-1" } }, auth)).status, "succeeded");

  let invoice = await h.getInvoice(invoiceId);

  assert.equal(invoice.status, "partially-refunded");
  assert.deepEqual(invoice.refundedAmount, money(400_000));
  assert.equal((await h.find("payment-refunds", { id: { equals: partial.body.refundId } }))[0].status, "succeeded");
  assert.equal((await eventsFor(invoiceId, "onInvoicePartiallyRefunded")).length, 1);

  const rest = await refund(invoiceId, { baseAmount: money(600_000), reason: "All returned", mode: "provider", items: [{ id: "a", quantity: 2 }] });

  assert.equal(rest.status, 200, JSON.stringify(rest.body));

  const cancel = (await h.find("payment-tasks", { attempt: { equals: attemptId } })).find((t) => t.kind === "cancel");

  assert.ok(cancel);
  assert.equal(cancel.payload.refundId, rest.body.refundId);

  const claimed = (await h.client.payment.claimTasks({ limit: 50, leaseMs: 60_000 }, auth)).tasks.find((t) => t.taskId === String(cancel.id));

  assert.ok(claimed);
  await h.client.payment.reportTask({ taskId: claimed.taskId, claimedAt: claimed.claimedAt, outcome: "succeeded" }, auth);
  invoice = await h.getInvoice(invoiceId);
  assert.equal(invoice.status, "refunded");
  assert.deepEqual(invoice.refundedAmount, money(1_000_000));
  assert.equal((await eventsFor(invoiceId, "onInvoiceRefunded")).length, 1);
});

test("provider refund fails for good: refund failed, onTaskFailed, invoice unchanged", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-cancel" });
  const r = await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Cancel", mode: "provider" });

  assert.equal(r.status, 200, JSON.stringify(r.body));

  const task = (await h.client.payment.claimTasks({ limit: 50, leaseMs: 60_000 }, auth)).tasks.find((t) => t.attemptId === attemptId);

  assert.equal(task.kind, "cancel");
  assert.equal((await h.client.payment.reportTask({ taskId: task.taskId, claimedAt: task.claimedAt, outcome: "failed", error: "LOAN_SETTLED" }, auth)).status, "failed");
  assert.equal((await h.find("payment-refunds", { id: { equals: r.body.refundId } }))[0].status, "failed");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");

  const failed = await eventsFor(invoiceId, "onTaskFailed");

  assert.equal(failed.length, 1);
  assert.equal(failed[0].payload.kind, "cancel");

  // A failed provider refund no longer holds the amount.
  assert.equal((await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Manual instead", mode: "manual" })).body.invoiceStatus, "refunded");
});

test("provider mode needs the capability the refund needs: REFUND_NOT_SUPPORTED otherwise", async () => {
  const manualOnly = await paidInvoice();
  const full = await refund(manualOnly.invoiceId, { baseAmount: money(1_000_000), reason: "x", mode: "provider" });

  assert.equal(full.status, 400);
  assert.equal(full.body.code, "REFUND_NOT_SUPPORTED");

  const cancelType = await paidInvoice({ type: "mock-cancel" });
  const partial = await refund(cancelType.invoiceId, { baseAmount: money(100_000), reason: "x", mode: "provider" });

  assert.equal(partial.status, 400);
  assert.equal(partial.body.code, "REFUND_NOT_SUPPORTED");
  assert.equal((await h.find("payment-refunds", { invoice: { in: [manualOnly.invoiceId, cancelType.invoiceId] } })).length, 0);
  assert.equal(
    (await h.find("payment-tasks", { attempt: { in: [manualOnly.attemptId, cancelType.attemptId] } })).length,
    0,
  );
});

test("refunded items must exist on the invoice and match the base amount", async () => {
  const { invoiceId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const unknown = await refund(invoiceId, { baseAmount: money(300_000), reason: "x", mode: "provider", items: [{ id: "zzz", quantity: 1 }] });
  const tooMany = await refund(invoiceId, { baseAmount: money(900_000), reason: "x", mode: "provider", items: [{ id: "a", quantity: 3 }] });
  const wrongSum = await refund(invoiceId, { baseAmount: money(200_000), reason: "x", mode: "provider", items: [{ id: "a", quantity: 1 }] });
  const noItems = await refund(invoiceId, { baseAmount: money(300_000), reason: "x", mode: "provider" });

  for (const r of [unknown, tooMany, wrongSum, noItems]) {
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "ITEMS_SUM_MISMATCH");
  }
});

/** Claims the attempt's queued task and reports it failed for good; returns the task id. */
async function failTask(attemptId) {
  const task = (await h.client.payment.claimTasks({ limit: 50, leaseMs: 60_000 }, auth)).tasks.find((t) => t.attemptId === attemptId);

  assert.ok(task, "no claimable task");
  assert.equal((await h.client.payment.reportTask({ taskId: task.taskId, claimedAt: task.claimedAt, outcome: "failed", error: "PROVIDER_DOWN" }, auth)).status, "failed");

  return task.taskId;
}

const taskRow = async (taskId) => (await h.find("payment-tasks", { id: { equals: taskId } }))[0];
const retry = (taskId) => h.adminPost("payment-tasks", "retry", taskId, h.admin);
const ids = (items) => items.map(({ id, quantity }) => ({ id, quantity }));

test("retrying a failed update rebuilds the new total and remaining items from refunds recorded since", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const provider = await refund(invoiceId, { baseAmount: money(300_000), reason: "One A", mode: "provider", items: [{ id: "a", quantity: 1 }] });
  const taskId = await failTask(attemptId);

  assert.equal((await refund(invoiceId, { baseAmount: money(400_000), reason: "B", mode: "manual", items: [{ id: "b", quantity: 1 }] })).status, 200);

  const r = await retry(taskId);

  assert.equal(r.status, 200, JSON.stringify(r.body));

  const task = await taskRow(taskId);

  assert.equal(task.status, "queued");
  assert.equal(task.kind, "update");
  assert.equal(task.payload.refundId, provider.body.refundId);
  assert.deepEqual(task.payload.amount, money(300_000));
  assert.deepEqual(ids(task.payload.items), [{ id: "a", quantity: 1 }]);
  assert.equal((await h.find("payment-refunds", { id: { equals: provider.body.refundId } }))[0].status, "queued");
});

test("retrying a failed update that now closes the base queues cancel with the closing total", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", adjustmentPercent: 3, withItems: true });
  const provider = await refund(invoiceId, { baseAmount: money(300_000), reason: "One A", mode: "provider", items: [{ id: "a", quantity: 1 }] });
  const taskId = await failTask(attemptId);

  await refund(invoiceId, { baseAmount: money(700_000), reason: "Rest", mode: "manual", items: [{ id: "a", quantity: 1 }, { id: "b", quantity: 1 }] });

  const r = await retry(taskId);

  assert.equal(r.status, 200, JSON.stringify(r.body));

  const task = await taskRow(taskId);
  // 1,030,000 paid; the manual refund took 700,000 + 21,000 adjustment.
  const closing = money(1_030_000 - 721_000);

  assert.equal(task.kind, "cancel");
  assert.deepEqual(task.payload.amount, closing);
  assert.deepEqual((await h.find("payment-refunds", { id: { equals: provider.body.refundId } }))[0].amount, closing);
});

test("retrying a failed provider refund that no longer fits is REFUND_EXCEEDS_PAID and changes nothing", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const provider = await refund(invoiceId, { baseAmount: money(300_000), reason: "One A", mode: "provider", items: [{ id: "a", quantity: 1 }] });
  const taskId = await failTask(attemptId);

  await refund(invoiceId, { baseAmount: money(1_000_000), reason: "All, manually", mode: "manual" });

  const r = await retry(taskId);

  assert.equal(r.status, 409);
  assert.equal(r.body.code, "REFUND_EXCEEDS_PAID");
  assert.equal((await taskRow(taskId)).status, "failed");
  assert.equal((await h.find("payment-refunds", { id: { equals: provider.body.refundId } }))[0].status, "failed");
});

test("a provider update after a refund that named no items is REFUND_NOT_SUPPORTED; cancel still works", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });

  await refund(invoiceId, { baseAmount: money(300_000), reason: "Goodwill", mode: "manual" });

  const update = await refund(invoiceId, { baseAmount: money(400_000), reason: "B", mode: "provider", items: [{ id: "b", quantity: 1 }] });

  assert.equal(update.status, 400);
  assert.equal(update.body.code, "REFUND_NOT_SUPPORTED");
  assert.equal((await h.find("payment-tasks", { attempt: { equals: attemptId } })).length, 0);

  const cancel = await refund(invoiceId, { baseAmount: money(700_000), reason: "Rest", mode: "provider" });

  assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
  assert.equal((await h.find("payment-tasks", { attempt: { equals: attemptId } }))[0].kind, "cancel");
});

test("operation errors are typed for API (sanity)", async () => {
  await assert.rejects(h.client.payment.reportTask({ taskId: "999999", claimedAt: new Date().toISOString(), outcome: "succeeded" }, auth), operationCode("INVALID_TRANSITION"));
});
