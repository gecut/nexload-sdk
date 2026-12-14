import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { isPaymentError, mockDescriptor } from "../../dist/index.js";
import { markDelivered } from "../../dist/payload/index.js";

import { money, paid, setup } from "./verify-helpers.mjs";

/** `mock` reconciles after 60 s; `mock-slow` after 600 s. `mock-deliver` needs Delivery. */
const slow = { ...mockDescriptor, type: "mock-slow", timing: { verifyDeadlineMs: 600_000, reconcileAfterMs: 600_000 } };
const deliver = { ...mockDescriptor, type: "mock-deliver", capabilities: { ...mockDescriptor.capabilities, deliver: true } };
const h = await setup({ methodTypes: [mockDescriptor, slow, deliver] });

test.after(() => h.destroy());

const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const claim = (leaseMs = 60_000) => h.client.payment.claimTasks({ limit: 50, leaseMs }, auth).then((r) => r.tasks);
const report = (taskId, outcome, extra = {}) => h.client.payment.reportTask({ taskId, outcome, ...extra }, auth);
const stuck = () => h.client.payment.listStuckAttempts({ limit: 100 }, auth).then((r) => r.attempts);
const eventsFor = (invoiceId, name) => h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });
const ago = (ms) => new Date(Date.now() - ms).toISOString();
/** Makes a backed-off task due now. */
const makeDue = (taskId) => h.setColumns("payment-tasks", taskId, { runAfter: ago(1_000) });
const delivery = { deliveredAt: new Date("2026-12-01T10:00:00.000Z"), invoiceNumber: "INV-1", products: ["کتاب"] };

/** A paid `mock-deliver` invoice whose delivery is `pending`. */
async function awaitingDelivery() {
  const attempt = await h.verifying({ type: "mock-deliver", providerRef: { requiresDelivery: true } });

  await h.record(attempt.attemptId, paid());
  assert.equal((await h.getInvoice(attempt.invoiceId)).delivery.status, "pending");

  return attempt;
}

/** Marks a pending invoice delivered and returns its `deliver` task row. */
async function deliverTask() {
  const attempt = await awaitingDelivery();

  await markDelivered(await h.req(), attempt.invoiceId, delivery);

  const [task] = await h.find("payment-tasks", { and: [{ attempt: { equals: attempt.attemptId } }, { kind: { equals: "deliver" } }] });

  return { ...attempt, task };
}

const code = (expected) => (error) => isPaymentError(error) && error.code === expected;

test("markDelivered queues a deliver task once; a second call is DELIVERY_NOT_PENDING", async () => {
  const attempt = await awaitingDelivery();
  const invoice = await markDelivered(await h.req(), attempt.invoiceId, delivery);

  assert.equal(invoice.id, attempt.invoiceId);

  const stored = await h.getInvoice(attempt.invoiceId);

  assert.equal(stored.delivery.status, "queued");
  assert.equal(stored.delivery.invoiceNumber, "INV-1");
  assert.equal(new Date(stored.delivery.deliveredAt).toISOString(), delivery.deliveredAt.toISOString());

  const tasks = await h.find("payment-tasks", { attempt: { equals: attempt.attemptId } });

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].kind, "deliver");
  assert.equal(tasks[0].status, "queued");
  assert.deepEqual(tasks[0].payload, { deliveredAt: delivery.deliveredAt.toISOString(), invoiceNumber: "INV-1", products: ["کتاب"] });

  await assert.rejects(markDelivered(await h.req(), attempt.invoiceId, delivery), code("DELIVERY_NOT_PENDING"));
  assert.equal((await h.find("payment-tasks", { attempt: { equals: attempt.attemptId } })).length, 1);
});

test("markDelivered on an invoice that needs no delivery is DELIVERY_NOT_PENDING", async () => {
  const attempt = await h.verifying();

  await h.record(attempt.attemptId, paid());
  await assert.rejects(markDelivered(await h.req(), attempt.invoiceId, delivery), code("DELIVERY_NOT_PENDING"));
  await assert.rejects(markDelivered(await h.req(), attempt.invoiceId, { ...delivery, products: [] }), TypeError);
});

test("claim holds a lease: a second claim inside the lease gets nothing, after the lease it gets the task", async () => {
  const { task, attemptId } = await deliverTask();
  const first = (await claim()).find((t) => t.taskId === String(task.id));

  assert.ok(first);
  assert.equal(first.kind, "deliver");
  assert.equal(first.attemptId, attemptId);
  assert.equal(first.methodType, "mock-deliver");
  assert.equal(first.mode, "sandbox");
  assert.equal(first.authority, (await h.getAttempt(attemptId)).authority);
  assert.deepEqual(first.providerRef, { requiresDelivery: true });
  assert.equal(first.tries, 0);
  assert.equal("sealedCredentials" in first, true);

  assert.equal((await h.find("payment-tasks", { id: { equals: task.id } }))[0].status, "claimed");
  assert.equal((await claim()).some((t) => t.taskId === String(task.id)), false);

  await sleep(20);

  assert.equal((await claim(10)).some((t) => t.taskId === String(task.id)), true);
});

test("reportTask succeeded on deliver: task succeeded, delivery delivered, onInvoiceDelivered", async () => {
  const { task, invoiceId } = await deliverTask();

  const claimed = (await claim()).find((t) => t.taskId === String(task.id));

  assert.ok(claimed);
  assert.equal((await report(String(task.id), "succeeded", { claimedAt: claimed.claimedAt, result: { ok: true } })).status, "succeeded");

  const stored = (await h.find("payment-tasks", { id: { equals: task.id } }))[0];

  assert.equal(stored.status, "succeeded");
  assert.deepEqual(stored.result, { ok: true });
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "delivered");
  assert.equal((await eventsFor(invoiceId, "onInvoiceDelivered")).length, 1);

  // A repeated report changes nothing and returns the current status.
  assert.equal((await report(String(task.id), "failed", { claimedAt: claimed.claimedAt })).status, "succeeded");
});

test("reportTask retry five times fails the task: delivery failed, onTaskFailed; admin retry re-queues it", async () => {
  const { task, invoiceId } = await deliverTask();
  const taskId = String(task.id);
  const statuses = [];

  for (let i = 0; i < 5; i += 1) {
    const claimed = (await claim()).find((t) => t.taskId === taskId);

    assert.ok(claimed, `claim ${i + 1}`);
    assert.equal(claimed.tries, i);
    statuses.push((await report(taskId, "retry", { claimedAt: claimed.claimedAt, error: "timeout" })).status);
    await makeDue(taskId);
  }

  assert.deepEqual(statuses, ["queued", "queued", "queued", "queued", "failed"]);

  const stored = (await h.find("payment-tasks", { id: { equals: task.id } }))[0];

  assert.equal(stored.status, "failed");
  assert.equal(stored.tries, 5);
  assert.equal(stored.lastError, "timeout");
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "failed");

  const failed = await eventsFor(invoiceId, "onTaskFailed");

  assert.equal(failed.length, 1);
  assert.equal(failed[0].payload.taskId, taskId);
  assert.equal(failed[0].payload.kind, "deliver");
  assert.equal((await claim()).some((t) => t.taskId === taskId), false);

  assert.equal((await h.adminPost("payment-tasks", "retry", taskId, h.owner)).status, 403);

  const retried = await h.adminPost("payment-tasks", "retry", taskId, h.admin);

  assert.equal(retried.status, 200, JSON.stringify(retried.body));
  assert.equal(retried.body.status, "queued");
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "queued");

  const again = (await claim()).find((t) => t.taskId === taskId);

  assert.equal(again.tries, 0);
  assert.equal((await h.adminPost("payment-tasks", "retry", taskId, h.admin)).status, 409);
});

test("admin retry of a superseded deliver task is refused", async () => {
  const { task, invoiceId, attemptId } = await deliverTask();
  const taskId = String(task.id);

  for (let i = 0; i < 5; i += 1) {
    const claimed = (await claim()).find((t) => t.taskId === taskId);

    await report(taskId, "retry", { claimedAt: claimed.claimedAt, error: "timeout" });
    await makeDue(taskId);
  }
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "failed");

  // The host marks it delivered again: a second deliver task now owns the delivery.
  await markDelivered(await h.req(), invoiceId, delivery);

  const queuedDeliveries = () => h.find("payment-tasks", { and: [{ attempt: { equals: attemptId } }, { kind: { equals: "deliver" } }, { status: { equals: "queued" } }] });

  assert.equal((await queuedDeliveries()).length, 1);
  assert.equal((await h.adminPost("payment-tasks", "retry", taskId, h.admin)).status, 409);
  assert.equal((await queuedDeliveries()).length, 1);
  assert.equal((await h.find("payment-tasks", { id: { equals: task.id } }))[0].status, "failed");
});

test("a retry backs the task off in CMS: runAfter moves out by 2^tries x 30 s and claims skip it until then", async () => {
  const { task } = await deliverTask();
  const taskId = String(task.id);
  const claimed = (await claim()).find((t) => t.taskId === taskId);

  assert.ok(claimed);

  const reportedAt = Date.now();

  await report(taskId, "retry", { claimedAt: claimed.claimedAt, error: "timeout" });

  const [stored] = await h.find("payment-tasks", { id: { equals: task.id } });
  const wait = Date.parse(stored.runAfter) - reportedAt;

  assert.equal(stored.status, "queued");
  assert.ok(wait >= 59_000 && wait <= 65_000, `first retry waits about 60 s, got ${wait} ms`);
  assert.equal((await claim()).some((t) => t.taskId === taskId), false);

  await makeDue(taskId);

  assert.equal((await claim()).some((t) => t.taskId === taskId), true);
});

test("backed-off tasks do not hold claim slots", async () => {
  const { attemptId } = await h.redirected();
  const later = new Date(Date.now() + 3_600_000).toISOString();

  for (let i = 0; i < 30; i += 1) {
    await h.payload.create({ collection: "payment-tasks", data: { kind: "cancel", attempt: Number(attemptId), status: "queued", tries: 1, payload: {}, runAfter: later } });
  }

  const fresh = await h.payload.create({ collection: "payment-tasks", data: { kind: "cancel", attempt: Number(attemptId), status: "queued", tries: 0, payload: {} } });
  const claimed = await h.client.payment.claimTasks({ limit: 20, leaseMs: 60_000 }, auth).then((r) => r.tasks);

  assert.equal(claimed.some((t) => t.taskId === String(fresh.id)), true);
  assert.equal(claimed.every((t) => t.tries === 0), true, "no backed-off task is claimed");
});

test("a report for a task that is no longer claimed returns its status unchanged", async () => {
  const { task } = await deliverTask();
  const taskId = String(task.id);

  assert.equal((await report(taskId, "succeeded", { claimedAt: new Date().toISOString() })).status, "queued");
  assert.equal((await h.find("payment-tasks", { id: { equals: task.id } }))[0].status, "queued");
});

test("listStuckAttempts honours each type's reconcileAfterMs and verifyDeadlineMs", async () => {
  const fast = await h.redirected({ type: "mock", methodData: { credentialsInput: { merchant: "m-fast" } } });
  const slowOne = await h.redirected({ type: "mock-slow" });
  const fresh = await h.verifying({ type: "mock" });
  const ago = (ms) => new Date(Date.now() - ms).toISOString();

  await h.setColumns("payment-attempts", fast.attemptId, { updatedAt: ago(120_000) });
  await h.setColumns("payment-attempts", slowOne.attemptId, { updatedAt: ago(120_000) });

  let ids = (await stuck()).map((a) => a.attemptId);

  assert.equal(ids.includes(fast.attemptId), true);
  assert.equal(ids.includes(slowOne.attemptId), false);
  assert.equal(ids.includes(fresh.attemptId), false);

  const fastRow = (await stuck()).find((a) => a.attemptId === fast.attemptId);

  assert.equal(fastRow.status, "redirected");
  assert.equal(fastRow.methodType, "mock");
  assert.equal(fastRow.authority, fast.authority);
  assert.deepEqual(fastRow.payable, money(1_000_000));
  assert.equal(fastRow.pastVerifyDeadline, false);
  assert.equal(typeof fastRow.sealedCredentials, "string");

  await h.setColumns("payment-attempts", slowOne.attemptId, { updatedAt: ago(700_000), createdAt: ago(700_000) });
  ids = (await stuck()).map((a) => a.attemptId);
  assert.equal(ids.includes(slowOne.attemptId), true);
  assert.equal((await stuck()).find((a) => a.attemptId === slowOne.attemptId).pastVerifyDeadline, true);
});

test("listStuckAttempts expires created attempts past expiresAt and does not return them", async () => {
  const method = await h.payload.create({ collection: "payment-methods", data: { type: "mock", title: "m", isEnabled: true, mode: "sandbox" } });
  const { createInvoice } = await import("../../dist/payload/index.js");
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: "stuck-created" }, owner: h.owner.id, amount: money(1_000_000) });
  const started = await h.client.payment.startAttempt(
    { ownerId: String(h.owner.id), invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: "stuck-created", expectedPayable: money(1_000_000) },
    auth,
  );
  const live = await h.client.payment.startAttempt(
    { ownerId: String(h.owner.id), invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: "stuck-live", expectedPayable: money(1_000_000) },
    auth,
  );

  await h.setColumns("payment-attempts", started.attemptId, { expiresAt: new Date(Date.now() - 1000).toISOString() });

  const ids = (await stuck()).map((a) => a.attemptId);

  assert.equal(ids.includes(started.attemptId), false);
  assert.equal((await h.getAttempt(started.attemptId)).status, "expired");
  assert.equal((await h.getAttempt(live.attemptId)).status, "created");
});

test("a stale report from an expired lease is ignored after another worker re-claims the task", async () => {
  const { task } = await deliverTask();
  const taskId = String(task.id);
  const first = (await claim()).find((t) => t.taskId === taskId);

  // The first worker's lease runs out; a second worker claims the task.
  await h.setColumns("payment-tasks", task.id, { claimedAt: new Date(Date.now() - 120_000).toISOString() });

  const second = (await claim(60_000)).find((t) => t.taskId === taskId);

  assert.ok(second, "re-claimed");
  assert.notEqual(second.claimedAt, first.claimedAt);

  // The first worker reports late: nothing changes.
  assert.equal((await report(taskId, "failed", { claimedAt: first.claimedAt, error: "late" })).status, "claimed");

  let stored = (await h.find("payment-tasks", { id: { equals: task.id } }))[0];

  assert.equal(stored.status, "claimed");
  assert.equal(stored.tries, 0);
  assert.equal(stored.lastError ?? null, null);

  // The current holder's report counts.
  assert.equal((await report(taskId, "succeeded", { claimedAt: second.claimedAt })).status, "succeeded");
  stored = (await h.find("payment-tasks", { id: { equals: task.id } }))[0];
  assert.equal(stored.status, "succeeded");
});
