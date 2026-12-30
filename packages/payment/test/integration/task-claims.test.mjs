import assert from "node:assert/strict";
import test from "node:test";

import { isPaymentError, mockDescriptor } from "../../dist/index.js";
import { markDelivered } from "../../dist/payload/index.js";

import { money, paid, setup } from "./verify-helpers.mjs";

/** `mock`: manual refunds only. `mock-loan`: Delivery, provider cancel and update. */
const loan = {
  ...mockDescriptor,
  type: "mock-loan",
  capabilities: { ...mockDescriptor.capabilities, cancel: true, update: true, deliver: true },
  requiresItems: true,
};
const h = await setup({ methodTypes: [mockDescriptor, loan] });

test.after(() => h.destroy());

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const items = [
  { id: "a", title: "Item A", quantity: 2, unitPrice: money(300_000) },
  { id: "b", title: "Item B", quantity: 1, unitPrice: money(400_000) },
];
const delivery = { deliveredAt: new Date("2026-12-01T10:00:00.000Z"), invoiceNumber: "INV-1", products: ["کتاب"] };
const ago = (ms) => new Date(Date.now() - ms).toISOString();

const claimAll = () => h.client.payment.claimTasks({ limit: 50, leaseMs: MINUTE }, auth).then((r) => r.tasks);
const claimOne = async (taskId) => (await claimAll()).find((task) => task.taskId === taskId);
const report = (task, outcome, extra = {}) =>
  h.client.payment.reportTask({ taskId: task.taskId, claimedAt: task.claimedAt, outcome, ...extra }, auth).then((r) => r.status);
const pending = (task, result = { refNumber: "R1" }) => report(task, "retry", { error: "PENDING", result });
const taskRow = async (taskId) => (await h.find("payment-tasks", { id: { equals: taskId } }))[0];
const taskOf = async (attemptId, kind) => (await h.find("payment-tasks", { and: [{ attempt: { equals: attemptId } }, { kind: { equals: kind } }] })).at(-1);
const refundRow = async (refundId) => (await h.find("payment-refunds", { id: { equals: refundId } }))[0];
const refund = (invoiceId, body) => h.adminPost("payment-invoices", "refund", invoiceId, h.admin, { reason: "Returned", ...body });
const retry = (taskId) => h.adminPost("payment-tasks", "retry", taskId, h.admin);
const eventsFor = (invoiceId, name) => h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });
const makeDue = (taskId) => h.setColumns("payment-tasks", taskId, { runAfter: ago(SECOND) });
/** Ends the lease of a claimed task as time does when its worker is gone. */
const loseLease = (taskId) => h.setColumns("payment-tasks", taskId, { claimedAt: ago(2 * MINUTE) });
const deliver = async (invoiceId) => markDelivered(await h.req(), invoiceId, delivery);
const notPending = (error) => isPaymentError(error) && error.code === "DELIVERY_NOT_PENDING";

async function paidLoan() {
  const attempt = await h.verifying({ type: "mock-loan", items, providerRef: { requiresDelivery: true } });

  await h.record(attempt.attemptId, paid());

  const invoice = await h.getInvoice(attempt.invoiceId);

  assert.equal(invoice.status, "paid");
  assert.equal(invoice.delivery.status, "pending");

  return attempt;
}

/** A paid invoice with a full provider refund, whose cancel task is queued. */
async function cancelling() {
  const attempt = await paidLoan();
  const { status, body } = await refund(attempt.invoiceId, { baseAmount: money(1_000_000), mode: "provider" });

  assert.equal(status, 200, JSON.stringify(body));

  return { ...attempt, refundId: body.refundId, taskId: String((await taskOf(attempt.attemptId, "cancel")).id) };
}

async function claimDue(taskId) {
  await makeDue(taskId);

  const task = await claimOne(taskId);

  assert.ok(task, "the task is claimed");

  return task;
}

async function assertHeld({ invoiceId, refundId }) {
  assert.equal((await refundRow(refundId)).status, "queued");
  assert.equal((await refund(invoiceId, { baseAmount: money(10), mode: "manual" })).body.code, "REFUND_EXCEEDS_PAID");
}

test("a pending task is polled for as long as the provider needs", async () => {
  const cancel = await cancelling();
  const { invoiceId, taskId } = cancel;

  for (let poll = 1; poll <= 12; poll += 1) {
    const task = await claimDue(taskId);

    assert.equal(task.tries, 0);
    assert.deepEqual(task.previousResult, poll === 1 ? undefined : { refNumber: "R1" });
    assert.equal(await pending(task), "queued");

    const row = await taskRow(taskId);
    const wait = Date.parse(row.runAfter) - Date.now();
    const expected = Math.min(2 ** (poll - 1) * MINUTE, 6 * HOUR);

    assert.ok(Math.abs(wait - expected) < 5 * SECOND, `poll ${poll} waits ${wait} ms, expected ${expected} ms`);
    assert.equal(row.tries, 0);
    assert.equal(row.polls, poll);
    assert.deepEqual(row.result, { refNumber: "R1" });
  }
  await assertHeld(cancel);

  assert.equal(await report(await claimDue(taskId), "succeeded", { result: {} }), "succeeded");
  assert.equal((await h.getInvoice(invoiceId)).status, "refunded");
  assert.equal((await refundRow(cancel.refundId)).status, "succeeded");
  assert.deepEqual((await taskRow(taskId)).result, { refNumber: "R1" }, "the reference of the accepted refund stays");
});

test("a later pending answer adds to the stored one", async () => {
  const { taskId } = await cancelling();

  await pending(await claimDue(taskId), { refNumber: "R1", providerData: { step: 1 } });
  await pending(await claimDue(taskId), { providerData: { step: 2 } });
  await pending(await claimDue(taskId), {});

  assert.deepEqual((await claimDue(taskId)).previousResult, { refNumber: "R1", providerData: { step: 2 } });
});

test("an error after the provider accepted a task never fails it", async () => {
  const cancel = await cancelling();
  const { taskId } = cancel;

  await pending(await claimDue(taskId));

  for (let i = 1; i <= 10; i += 1) {
    assert.equal(await report(await claimDue(taskId), "retry", { error: "GATEWAY_TIMEOUT" }), "queued");

    const row = await taskRow(taskId);

    assert.equal(row.tries, i);
    assert.equal(row.lastError, "GATEWAY_TIMEOUT");
    assert.deepEqual(row.result, { refNumber: "R1" });
    assert.ok(Date.parse(row.runAfter) - Date.now() <= 6 * HOUR);
  }
  await assertHeld(cancel);

  // The provider's own refusal is final.
  assert.equal(await report(await claimDue(taskId), "failed", { error: "LOAN_SETTLED", result: { failureCode: "LOAN_SETTLED" } }), "failed");
  assert.equal((await refundRow(cancel.refundId)).status, "failed");
});

test("without a pending answer the fifth error fails the task", async () => {
  const { taskId, refundId } = await cancelling();
  const statuses = [];

  for (let i = 0; i < 5; i += 1) statuses.push(await report(await claimDue(taskId), "retry", { error: "GATEWAY_TIMEOUT" }));

  assert.deepEqual(statuses, ["queued", "queued", "queued", "queued", "failed"]);
  assert.equal((await refundRow(refundId)).status, "failed");
});

test("a task that was pending before the count of polls existed counts as accepted", async () => {
  const cancel = await cancelling();
  const { taskId } = cancel;

  await h.setColumns("payment-tasks", taskId, { tries: 4, lastError: "PENDING", polls: null, claims: null });

  const task = await claimDue(taskId);

  assert.deepEqual(task.previousResult, {});
  assert.equal(await report(task, "retry", { error: "GATEWAY_TIMEOUT" }), "queued");
  assert.equal(await report(await claimDue(taskId), "retry", { error: "GATEWAY_ERROR" }), "queued");
  await assertHeld(cancel);
});

test("a task pending for days is named in one error line per report and goes on", async () => {
  const { taskId } = await cancelling();
  const lines = () => h.logs.filter((entry) => entry.event === "payment.task.pending_long" && entry.taskId === taskId);

  assert.equal(await pending(await claimDue(taskId)), "queued");
  assert.equal(lines().length, 0);

  await h.setColumns("payment-tasks", taskId, { createdAt: ago(4 * DAY) });
  assert.equal(await pending(await claimDue(taskId)), "queued");
  assert.equal(await pending(await claimDue(taskId)), "queued");
  assert.deepEqual(lines().map((line) => line.level), ["error", "error"]);
});

test("a task whose result never arrives fails after 20 claims", async () => {
  const { invoiceId, taskId, refundId } = await cancelling();

  for (let i = 1; i <= 20; i += 1) {
    assert.ok(await claimOne(taskId), `claim ${i}`);
    assert.equal((await taskRow(taskId)).claims, i);
    await loseLease(taskId);
  }

  assert.equal(await claimOne(taskId), undefined);

  const row = await taskRow(taskId);

  assert.equal(row.status, "failed");
  assert.equal(row.lastError, "REPORT_MISSING");
  assert.equal((await refundRow(refundId)).status, "failed");

  const failed = await eventsFor(invoiceId, "onTaskFailed");

  assert.equal(failed.length, 1);
  assert.equal(failed[0].payload.error, "REPORT_MISSING");
  assert.equal(failed[0].payload.refundId, refundId);
  assert.equal(h.logs.filter((entry) => entry.event === "payment.task.failed" && entry.taskId === taskId && entry.level === "warn").length, 1);

  assert.equal((await retry(taskId)).status, 200);

  const { claims, polls, tries, status } = await taskRow(taskId);

  assert.deepEqual({ claims, polls, tries, status }, { claims: 0, polls: 0, tries: 0, status: "queued" });
});

test("a report of any outcome sets the claims back", async () => {
  const { taskId } = await cancelling();

  for (const answer of [(task) => pending(task), (task) => report(task, "retry", { error: "GATEWAY_ERROR" }), (task) => report(task, "failed", { error: "NO" })]) {
    await claimDue(taskId);
    await loseLease(taskId);

    const task = await claimDue(taskId);

    assert.equal((await taskRow(taskId)).claims, 2);
    await answer(task);
    assert.equal((await taskRow(taskId)).claims, 0);
  }
  assert.equal((await retry(taskId)).status, 200);
  assert.equal((await claimDue(taskId)).previousResult, undefined, "a retry by an admin is a new request");
});

test("a queued delivery ends when the purchase is cancelled", async () => {
  const { invoiceId, attemptId, taskId } = await cancelling();

  await deliver(invoiceId);
  assert.equal(await report(await claimOneAnd(taskId, attemptId), "succeeded"), "succeeded");

  const invoice = await h.getInvoice(invoiceId);
  const task = await taskOf(attemptId, "deliver");

  assert.equal(invoice.status, "refunded");
  assert.equal(invoice.delivery.status, "not-required");
  assert.equal(task.status, "failed");
  assert.equal(task.lastError, "PURCHASE_CANCELLED");
  assert.equal(await claimOne(String(task.id)), undefined);
  assert.equal((await eventsFor(invoiceId, "onTaskFailed")).length, 0);

  const retried = await retry(String(task.id));

  assert.equal(retried.status, 409);
  assert.equal(retried.body.code, "INVALID_TRANSITION");
  await assert.rejects(deliver(invoiceId), notPending);
});

/** Claims the cancel task and leaves the deliver task of the attempt queued, as a worker does that takes one task. */
async function claimOneAnd(taskId, attemptId) {
  const task = await claimOne(taskId);
  const other = await taskOf(attemptId, "deliver");

  await h.setColumns("payment-tasks", String(other.id), { status: "queued", claimedAt: null });

  return task;
}

test("a delivery that a worker held when the purchase was cancelled is not sent again", async () => {
  const { invoiceId, attemptId, taskId } = await cancelling();

  await deliver(invoiceId);

  const tasks = await claimAll();
  const held = tasks.find((task) => task.attemptId === attemptId && task.kind === "deliver");

  await report(tasks.find((task) => task.taskId === taskId), "succeeded");
  assert.equal(await report(held, "retry", { error: "GATEWAY_TIMEOUT" }), "queued");
  await makeDue(held.taskId);
  assert.equal(await claimOne(held.taskId), undefined);

  const row = await taskRow(held.taskId);

  assert.equal(row.status, "failed");
  assert.equal(row.lastError, "PURCHASE_CANCELLED");
  assert.equal((await eventsFor(invoiceId, "onTaskFailed")).length, 0);
});

test("after a full provider refund nothing is delivered", async () => {
  const { invoiceId, attemptId, taskId } = await cancelling();

  await report(await claimOne(taskId), "succeeded");
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "not-required");
  await assert.rejects(deliver(invoiceId), notPending);
  assert.equal(await taskOf(attemptId, "deliver"), undefined);
});

test("a refund by hand or of a part leaves the delivery to the host", async () => {
  const byHand = await paidLoan();

  assert.equal((await refund(byHand.invoiceId, { baseAmount: money(1_000_000), mode: "manual" })).body.invoiceStatus, "refunded");
  await deliver(byHand.invoiceId);
  assert.equal((await taskOf(byHand.attemptId, "deliver")).status, "queued");

  const partly = await paidLoan();

  await refund(partly.invoiceId, { baseAmount: money(400_000), mode: "provider", items: [{ id: "b", quantity: 1 }] });
  await report(await claimOne(String((await taskOf(partly.attemptId, "update")).id)), "succeeded");
  assert.equal((await h.getInvoice(partly.invoiceId)).status, "partially-refunded");
  await deliver(partly.invoiceId);
  assert.equal((await taskOf(partly.attemptId, "deliver")).status, "queued");
});

test("the cancel of another payment of the invoice leaves its delivery alone", async () => {
  const { invoiceId, attemptId, methodId, payable } = await paidLoan();

  await h.payload.update({ collection: "payment-invoices", id: invoiceId, data: { status: "open" } });

  const second = await h.client.payment.startAttempt({ ownerId: String(h.owner.id), invoiceId, methodId, idempotencyKey: "second", expectedPayable: payable }, auth);

  await h.attach(second.attemptId);
  await h.payload.update({ collection: "payment-invoices", id: invoiceId, data: { status: "paid" } });
  assert.equal((await h.record(second.attemptId, paid())).late, true);
  await deliver(invoiceId);
  await report(await claimOne(String((await taskOf(second.attemptId, "cancel")).id)), "succeeded");

  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "queued");
  assert.equal(String((await h.getInvoice(invoiceId)).paidAttempt), attemptId);
  assert.notEqual((await taskOf(attemptId, "deliver")).status, "failed");
});

test("the cancel of a wrong amount is not sent once the right amount paid the attempt", async () => {
  const { attemptId, invoiceId } = await h.verifying({ type: "mock-loan", items });

  await h.record(attemptId, paid(money(999_000)));

  const cancel = String((await taskOf(attemptId, "cancel")).id);

  await h.record(attemptId, paid());
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal(await claimOne(cancel), undefined);
  assert.equal((await taskRow(cancel)).status, "failed");
  assert.equal((await taskRow(cancel)).lastError, "PAYMENT_CONFIRMED");
  assert.equal((await eventsFor(invoiceId, "onTaskFailed")).length, 0);
  assert.equal((await retry(cancel)).body.code, "INVALID_TRANSITION");
  assert.equal((await taskRow(cancel)).status, "failed");
});

test("a cancel of a wrong amount that the provider accepted is followed on the paid attempt, and its success is an error line", async () => {
  const { attemptId, invoiceId } = await h.verifying({ type: "mock-loan", items });

  await h.record(attemptId, paid(money(999_000)));

  const cancel = await claimOne(String((await taskOf(attemptId, "cancel")).id));

  await h.record(attemptId, paid());
  await pending(cancel);
  await report(await claimDue(cancel.taskId), "succeeded");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");

  const lines = h.logs.filter((entry) => entry.event === "payment.task.paid_attempt_cancelled" && entry.taskId === cancel.taskId);

  assert.deepEqual(lines.map((line) => line.level), ["error"]);
});
