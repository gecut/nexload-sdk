import assert from "node:assert/strict";
import test from "node:test";

import { mockDescriptor } from "../../dist/index.js";
import { cancelInvoice } from "../../dist/payload/index.js";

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
async function paidInvoice({ type = "mock", adjustmentPercent = 0, withItems = false, lines = withItems ? items : undefined } = {}) {
  const payable = money(1_000_000 + adjustmentPercent * 10_000);
  const attempt = await h.verifying({ type, payable, methodData: { adjustmentPercent }, ...(lines ? { items: lines } : {}) });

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

test("a refund that is no whole amount in the unit of the invoice is refused and writes nothing", async () => {
  const { attemptId, invoiceId } = await h.verifying({ amount: money(100_000, "IRT") });

  await h.record(attemptId, paid());
  assert.deepEqual(await refund(invoiceId, { baseAmount: money(15, "IRR"), reason: "Rounding", mode: "manual" }), { status: 400, body: { code: "INVALID_AMOUNT" } });
  assert.equal(await h.count("payment-refunds", { invoice: { equals: invoiceId } }), 0);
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

/** Claims the attempt's queued task and reports `outcome` for it; returns the task id. */
async function endTask(attemptId, outcome, status = outcome) {
  const task = (await h.client.payment.claimTasks({ limit: 50, leaseMs: 60_000 }, auth)).tasks.find((t) => t.attemptId === attemptId);

  assert.ok(task, "no claimable task");

  const error = outcome === "succeeded" ? {} : { error: "PROVIDER_DOWN" };

  assert.equal((await h.client.payment.reportTask({ taskId: task.taskId, claimedAt: task.claimedAt, outcome, ...error }, auth)).status, status);

  return task.taskId;
}

const failTask = (attemptId) => endTask(attemptId, "failed");

const taskRow = async (taskId) => (await h.find("payment-tasks", { id: { equals: taskId } }))[0];
const retry = (taskId) => h.adminPost("payment-tasks", "retry", taskId, h.admin);
const ids = (items) => items.map(({ id, quantity }) => ({ id, quantity }));

test("retrying a failed update rebuilds the new total and remaining items from refunds recorded since", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const provider = await refund(invoiceId, { baseAmount: money(300_000), reason: "One A", mode: "provider", items: [{ id: "a", quantity: 1 }] });
  const taskId = await failTask(attemptId);

  assert.equal((await refund(invoiceId, { baseAmount: money(400_000), reason: "B", mode: "provider", items: [{ id: "b", quantity: 1 }] })).status, 200);
  await endTask(attemptId, "succeeded");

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

  await refund(invoiceId, { baseAmount: money(700_000), reason: "Rest", mode: "provider", items: [{ id: "a", quantity: 1 }, { id: "b", quantity: 1 }] });
  await endTask(attemptId, "succeeded");

  const r = await retry(taskId);

  assert.equal(r.status, 200, JSON.stringify(r.body));

  const task = await taskRow(taskId);
  // 1,030,000 paid; the other refund took 700,000 + 21,000 adjustment.
  const closing = money(1_030_000 - 721_000);

  assert.equal(task.kind, "cancel");
  assert.deepEqual(task.payload.amount, closing);
  assert.deepEqual((await h.find("payment-refunds", { id: { equals: provider.body.refundId } }))[0].amount, closing);
});

test("retrying a failed provider refund that no longer fits is REFUND_EXCEEDS_PAID and changes nothing", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const provider = await refund(invoiceId, { baseAmount: money(1_000_000), reason: "All", mode: "provider" });
  const taskId = await failTask(attemptId);

  await refund(invoiceId, { baseAmount: money(300_000), reason: "One A", mode: "provider", items: [{ id: "a", quantity: 1 }] });
  await endTask(attemptId, "succeeded");

  const r = await retry(taskId);

  assert.equal(r.status, 409);
  assert.equal(r.body.code, "REFUND_EXCEEDS_PAID");
  assert.equal((await taskRow(taskId)).status, "failed");
  assert.equal((await h.find("payment-refunds", { id: { equals: provider.body.refundId } }))[0].status, "failed");
});

/** The answer to a provider refund after a manual one: how much the provider holds by now is unknown. */
const priorManual = { status: 400, body: { code: "REFUND_NOT_SUPPORTED", reason: "prior-manual-refund" } };

test("after a manual refund the provider gets no update and no cancel, and the rest is refunded manually", async () => {
  for (const lines of [undefined, [{ id: "a", quantity: 1 }]]) {
    const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });

    assert.equal((await refund(invoiceId, { baseAmount: money(300_000), reason: "Cash", mode: "manual", items: lines })).status, 200);

    const update = await refund(invoiceId, { baseAmount: money(400_000), reason: "B", mode: "provider", items: [{ id: "b", quantity: 1 }] });
    const cancel = await refund(invoiceId, { baseAmount: money(700_000), reason: "Rest", mode: "provider" });

    assert.deepEqual(update, priorManual);
    assert.deepEqual(cancel, priorManual);
    assert.equal(await h.count("payment-tasks", { attempt: { equals: attemptId } }), 0);
    assert.equal(await h.count("payment-refunds", { invoice: { equals: invoiceId } }), 1);

    const rest = await refund(invoiceId, { baseAmount: money(700_000), reason: "Rest", mode: "manual" });

    assert.deepEqual([rest.status, rest.body.invoiceStatus], [200, "refunded"]);
    assert.deepEqual((await h.getInvoice(invoiceId)).refundedAmount, money(1_000_000));
  }
  assert.ok(h.logs.some((entry) => entry.event === "payment.refund_refused" && entry.reason === "prior-manual-refund" && entry.level === "warn"));
});

test("a failed provider refund is not retried after a manual refund, whether it would update or cancel", async () => {
  // The whole purchase, one line, and one line that a manual refund of the rest turns into a cancel.
  for (const [body, manual] of [
    [{ baseAmount: money(1_000_000) }, 300_000],
    [{ baseAmount: money(300_000), items: [{ id: "a", quantity: 1 }] }, 300_000],
    [{ baseAmount: money(300_000), items: [{ id: "a", quantity: 1 }] }, 700_000],
  ]) {
    const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
    const provider = await refund(invoiceId, { ...body, reason: "By provider", mode: "provider" });
    const taskId = await failTask(attemptId);

    assert.equal((await refund(invoiceId, { baseAmount: money(manual), reason: "Cash", mode: "manual" })).status, 200);
    assert.deepEqual(await retry(taskId), priorManual);
    assert.equal((await taskRow(taskId)).status, "failed");
    assert.equal((await h.find("payment-refunds", { id: { equals: provider.body.refundId } }))[0].status, "failed");
    assert.deepEqual((await h.getInvoice(invoiceId)).refundedAmount, money(manual));
  }
});

test("a manual refund after a provider refund is accepted", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });

  await refund(invoiceId, { baseAmount: money(400_000), reason: "B", mode: "provider", items: [{ id: "b", quantity: 1 }] });
  await endTask(attemptId, "succeeded");

  const rest = await refund(invoiceId, { baseAmount: money(600_000), reason: "Cash", mode: "manual" });

  assert.deepEqual([rest.status, rest.body.invoiceStatus], [200, "refunded"]);
});

const refundsOf = (invoiceId) => h.find("payment-refunds", { invoice: { equals: invoiceId } });
const tasksOf = (attemptId) => h.find("payment-tasks", { attempt: { equals: attemptId } });

test("a manual refund sent twice with one key is one refund", async () => {
  const { invoiceId } = await paidInvoice({ withItems: true });
  const body = { baseAmount: money(300_000), reason: "One A", mode: "manual", items: [{ id: "a", quantity: 1 }], idempotencyKey: "form-1" };
  const first = await refund(invoiceId, body);
  const again = await refund(invoiceId, body);

  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(again, first);

  const [row, ...others] = await refundsOf(invoiceId);

  assert.equal(others.length, 0);
  assert.equal(row.idempotencyScope, `${invoiceId}:form-1`);
  assert.deepEqual((await h.getInvoice(invoiceId)).refundedAmount, money(300_000));
  assert.equal((await eventsFor(invoiceId, "onInvoicePartiallyRefunded")).length, 1);

  // The same amount in the other unit is the same request.
  assert.deepEqual(await refund(invoiceId, { ...body, baseAmount: money(30_000, "IRT") }), first);
  assert.equal(h.logs.filter((entry) => entry.event === "payment.refund.created" && entry.invoiceId === invoiceId).length, 1);
  assert.equal(h.logs.filter((entry) => entry.event === "payment.refund.repeated" && entry.invoiceId === invoiceId).length, 2);
});

test("a closing refund sent again answers the first one, not REFUND_EXCEEDS_PAID", async () => {
  const { invoiceId } = await paidInvoice();
  const body = { baseAmount: money(1_000_000), reason: "All", mode: "manual", idempotencyKey: "form-1" };
  const first = await refund(invoiceId, body);

  assert.equal(first.body.invoiceStatus, "refunded");
  assert.deepEqual(await refund(invoiceId, body), first);
  assert.equal((await refundsOf(invoiceId)).length, 1);
});

test("a provider refund sent twice with one key is one refund and one task", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const body = { baseAmount: money(300_000), reason: "One A", mode: "provider", items: [{ id: "a", quantity: 1 }], idempotencyKey: "form-1" };
  const first = await refund(invoiceId, body);

  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.deepEqual(await refund(invoiceId, body), first);
  assert.equal((await tasksOf(attemptId)).length, 1);

  await endTask(attemptId, "succeeded");

  // A later repeat says how the refund stands now.
  const later = await refund(invoiceId, body);

  assert.deepEqual(later.body, { ...first.body, status: "succeeded", invoiceStatus: "partially-refunded" });
  assert.equal((await refundsOf(invoiceId)).length, 1);
  assert.equal((await tasksOf(attemptId)).length, 1);
  assert.deepEqual((await h.getInvoice(invoiceId)).refundedAmount, money(300_000));
});

test("a provider refund that failed is not sent again by its key", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-cancel" });
  const body = { baseAmount: money(1_000_000), reason: "All", mode: "provider", idempotencyKey: "form-1" };
  const first = await refund(invoiceId, body);

  await failTask(attemptId);

  const again = await refund(invoiceId, body);

  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { ...first.body, status: "failed" });
  assert.equal((await tasksOf(attemptId)).length, 1);
});

test("one key with other values is IDEMPOTENCY_CONFLICT; without a key two refunds are recorded", async () => {
  const { invoiceId } = await paidInvoice({ withItems: true });
  const body = { baseAmount: money(300_000), reason: "One A", mode: "manual", items: [{ id: "a", quantity: 1 }], idempotencyKey: "form-1" };

  assert.equal((await refund(invoiceId, body)).status, 200);

  const { items: _items, ...withoutItems } = body;

  for (const other of [
    { ...body, baseAmount: money(400_000) },
    { ...body, reason: "Another reason" },
    { ...body, mode: "provider" },
    { ...body, items: [{ id: "a", quantity: 2 }] },
    withoutItems,
  ]) {
    const r = await refund(invoiceId, other);

    assert.equal(r.status, 409);
    assert.equal(r.body.code, "IDEMPOTENCY_CONFLICT");
  }
  assert.equal((await refundsOf(invoiceId)).length, 1);

  // The key belongs to one invoice.
  const other = await paidInvoice({ withItems: true });

  assert.equal((await refund(other.invoiceId, body)).status, 200);
  assert.equal((await refundsOf(other.invoiceId)).length, 1);

  const { idempotencyKey: _key, ...withoutKey } = { ...body, baseAmount: money(100_000), items: undefined };

  assert.equal((await refund(other.invoiceId, withoutKey)).status, 200);
  assert.equal((await refund(other.invoiceId, withoutKey)).status, 200);
  assert.equal((await refundsOf(other.invoiceId)).length, 3);
  assert.deepEqual((await h.getInvoice(other.invoiceId)).refundedAmount, money(500_000));
});

test("a refused refund does not use up its key; a bad key is refused", async () => {
  const { invoiceId } = await paidInvoice();
  const body = { reason: "x", mode: "manual", idempotencyKey: "form-1" };

  assert.equal((await refund(invoiceId, { ...body, baseAmount: money(1_000_010) })).body.code, "REFUND_EXCEEDS_PAID");
  assert.equal((await refund(invoiceId, { ...body, baseAmount: money(100_000) })).status, 200);

  for (const idempotencyKey of ["", "k".repeat(201), 7, null]) {
    const r = await refund(invoiceId, { ...body, baseAmount: money(100_000), idempotencyKey });

    assert.equal(r.status, 400);
    assert.equal(r.body.code, "INVALID_IDEMPOTENCY_KEY");
  }
  assert.equal((await refundsOf(invoiceId)).length, 1);
});

test("one provider refund at a time", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const oneA = { baseAmount: money(300_000), reason: "One A", mode: "provider", items: [{ id: "a", quantity: 1 }] };

  assert.equal((await refund(invoiceId, oneA)).status, 200);

  // The provider was down, so the task waits for its next try. It still carries the total for the state it was made in.
  const taskId = await endTask(attemptId, "retry", "queued");

  for (const body of [oneA, { baseAmount: money(700_000), reason: "Rest", mode: "provider" }]) {
    const r = await refund(invoiceId, body);

    assert.equal(r.status, 409);
    assert.equal(r.body.code, "REFUND_IN_PROGRESS");
  }
  assert.equal((await refundsOf(invoiceId)).length, 1);
  assert.equal((await tasksOf(attemptId)).length, 1);

  await h.setColumns("payment-tasks", taskId, { runAfter: new Date(Date.now() - 1_000).toISOString() });
  await endTask(attemptId, "succeeded");

  const rest = await refund(invoiceId, { baseAmount: money(700_000), reason: "Rest", mode: "provider" });

  assert.equal(rest.status, 200, JSON.stringify(rest.body));

  const cancel = (await tasksOf(attemptId)).find((task) => task.kind === "cancel");

  assert.deepEqual(cancel.payload.amount, money(700_000));
});

test("a manual refund is accepted while a provider refund is queued", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const oneA = { baseAmount: money(300_000), reason: "One A", items: [{ id: "a", quantity: 1 }] };

  assert.equal((await refund(invoiceId, { ...oneA, mode: "provider" })).status, 200);
  // Money that moved outside the system needs no provider.
  assert.equal((await refund(invoiceId, { ...oneA, mode: "manual" })).status, 200);
  await endTask(attemptId, "succeeded");
  assert.deepEqual((await h.getInvoice(invoiceId)).refundedAmount, money(600_000));
  assert.deepEqual(await refund(invoiceId, { baseAmount: money(400_000), reason: "B", mode: "provider", items: [{ id: "b", quantity: 1 }] }), priorManual);
});

test("a failed provider refund is not retried while another one is queued", async () => {
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", withItems: true });
  const first = await refund(invoiceId, { baseAmount: money(300_000), reason: "One A", mode: "provider", items: [{ id: "a", quantity: 1 }] });
  const taskId = await failTask(attemptId);
  const second = await refund(invoiceId, { baseAmount: money(400_000), reason: "B", mode: "provider", items: [{ id: "b", quantity: 1 }] });

  assert.equal(second.status, 200, JSON.stringify(second.body));

  const refused = await retry(taskId);

  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, "REFUND_IN_PROGRESS");
  assert.equal((await taskRow(taskId)).status, "failed");
  assert.equal((await h.find("payment-refunds", { id: { equals: first.body.refundId } }))[0].status, "failed");

  await endTask(attemptId, "succeeded");
  assert.equal((await retry(taskId)).status, 200);
  assert.deepEqual((await taskRow(taskId)).payload.amount, money(300_000));
});

test("repeated item ids refuse a partial provider refund", async () => {
  const lines = [
    { id: "a", title: "Small A", quantity: 1, unitPrice: money(200_000) },
    { id: "a", title: "Large A", quantity: 1, unitPrice: money(300_000) },
    { id: "b", title: "B", quantity: 1, unitPrice: money(500_000) },
  ];
  const { invoiceId, attemptId } = await paidInvoice({ type: "mock-bnpl", lines });

  for (const named of [[{ id: "a", quantity: 1 }], undefined]) {
    const r = await refund(invoiceId, { baseAmount: money(200_000), reason: "One A", mode: "provider", items: named });

    assert.deepEqual(r, { status: 400, body: { code: "REFUND_NOT_SUPPORTED", reason: "repeated-item-ids" } });
  }
  assert.equal((await refundsOf(invoiceId)).length, 0);

  const all = await refund(invoiceId, { baseAmount: money(1_000_000), reason: "All", mode: "provider" });

  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.deepEqual((await tasksOf(attemptId)).map(({ kind, payload }) => [kind, payload.amount]), [["cancel", money(1_000_000)]]);

  const other = await paidInvoice({ type: "mock-bnpl", lines });

  assert.equal((await refund(other.invoiceId, { baseAmount: money(200_000), reason: "One A", mode: "manual" })).status, 200);
});

test("a payment that came too late for its invoice is not refunded through the invoice", async () => {
  const late = await h.redirected();

  await cancelInvoice(await h.req(), late.invoiceId);
  await h.begin(late.attemptId);
  await h.record(late.attemptId, paid());

  assert.equal((await h.getAttempt(late.attemptId)).status, "paid");
  assert.equal((await h.getInvoice(late.invoiceId)).status, "cancelled");

  const expired = await h.redirected();

  // An invoice past its deadline keeps the status `open`.
  await h.setColumns("payment-invoices", expired.invoiceId, { expiresAt: new Date(Date.now() - 60_000).toISOString() });
  await h.begin(expired.attemptId);
  await h.record(expired.attemptId, paid());

  for (const { invoiceId } of [late, expired]) {
    for (const mode of ["manual", "provider"]) {
      const r = await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Came late", mode, idempotencyKey: "form-1" });

      assert.equal(r.status, 409);
      assert.equal(r.body.code, "INVALID_TRANSITION");
    }
    assert.equal((await refundsOf(invoiceId)).length, 0);
    assert.equal((await h.getInvoice(invoiceId)).refundedAmount?.amount ?? null, null);
  }
});

test("operation errors are typed for API (sanity)", async () => {
  await assert.rejects(h.client.payment.reportTask({ taskId: "999999", claimedAt: new Date().toISOString(), outcome: "succeeded" }, auth), operationCode("INVALID_TRANSITION"));
});
