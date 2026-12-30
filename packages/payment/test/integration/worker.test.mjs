import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapter, mockDescriptor } from "../../dist/index.js";
import { markDelivered } from "../../dist/payload/index.js";
import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

import { createServiceClient } from "./fixture.mjs";
import { money, setup } from "./verify-helpers.mjs";

const MERCHANT = "merchant-secret-5521";
const credentialsInput = { merchant: MERCHANT };

/**
 * `mock` has inquiry. `mock-noinq` has none, so the reconciler calls `verify` and, past the 600 s
 * verify window, fails the attempt. `mock-cancel` refunds through a provider cancel;
 * `mock-deliver` needs Delivery.
 */
const noInquiry = { ...mockDescriptor, type: "mock-noinq", capabilities: {} };
const cancelType = { ...mockDescriptor, type: "mock-cancel", capabilities: { inquiry: true, cancel: true } };
const deliverType = { ...mockDescriptor, type: "mock-deliver", capabilities: { inquiry: true, deliver: true } };
/** BNPL: a mismatch queues a provider cancel. */
const bnplType = { ...mockDescriptor, type: "mock-bnpl", capabilities: { inquiry: true, cancel: true }, requiresItems: true };
/** Reports success without the verified amount, as a broken real adapter might. */
const bareType = { ...mockDescriptor, type: "mock-bare", capabilities: { inquiry: true } };
/** Registered in CMS only: the API server has no adapter for it. */
const orphanType = { ...mockDescriptor, type: "mock-orphan", capabilities: { inquiry: true } };
/** Its inquiry throws an error quoting a secret. */
const boomType = { ...mockDescriptor, type: "mock-boom", capabilities: { inquiry: true } };

const h = await setup({ methodTypes: [mockDescriptor, noInquiry, cancelType, deliverType, bnplType, bareType, orphanType, boomType] });

test.after(() => h.destroy());

const scenarios = {};
const mock = mockAdapter({ scenarios });
const calls = { verify: 0, cancel: 0, deliver: [] };
/** What each `mock-cancel` call does: a TaskResult status, or `throw`. */
const cancelPlan = [];
/** While set, `mock-cancel` calls wait on it. */
const gate = { promise: undefined };
const impl = { request: mock.request, parseCallback: mock.parseCallback, redact: mock.redact };
const noInquiryAdapter = defineAdapter(noInquiry, {
  ...impl,
  verify: (ctx) => {
    calls.verify += 1;

    return mock.verify(ctx);
  },
});
const cancelAdapter = defineAdapter(cancelType, {
  ...impl,
  verify: mock.verify,
  inquiry: mock.inquiry,
  cancel: async () => {
    calls.cancel += 1;
    await gate.promise;

    const next = cancelPlan.shift() ?? "succeeded";

    if (next === "throw") throw Object.assign(new Error(`provider unreachable for ${MERCHANT}`), { code: "ECONNRESET" });

    return next === "failed" ? { status: "failed", failureCode: "mock-cancel-refused" } : { status: next, refNumber: "c-1", providerData: { merchant: MERCHANT } };
  },
});
const deliverAdapter = defineAdapter(deliverType, {
  ...impl,
  verify: mock.verify,
  inquiry: mock.inquiry,
  deliver: async (ctx) => {
    calls.deliver.push(ctx.delivery);

    return { status: "succeeded" };
  },
});

const bnplCancels = [];
const bnplAdapter = defineAdapter(bnplType, {
  ...impl,
  verify: mock.verify,
  inquiry: mock.inquiry,
  cancel: async (ctx) => {
    bnplCancels.push({ attemptId: ctx.attempt.id, amount: ctx.amount });

    return { status: "succeeded" };
  },
});
const bare = async () => ({ status: "already-verified", refNumber: "bare-1" });
const bareAdapter = defineAdapter(bareType, { ...impl, verify: bare, inquiry: bare });
const boomInquiry = async () => {
  throw new Error(`inquiry refused merchant ${MERCHANT}`);
};
const boomAdapter = defineAdapter(boomType, { ...impl, verify: mock.verify, inquiry: boomInquiry });

const log = createTestLogger({ level: "debug" });

function newServer(cms = createServiceClient(h.payload, h.serviceToken)) {
  return createPaymentServer({
    cms,
    sealPrivateKeys: [h.keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [mock, noInquiryAdapter, cancelAdapter, deliverAdapter, bnplAdapter, bareAdapter, boomAdapter],
    logger: log.logger,
    adapterTimeoutMs: 200,
  });
}

const server = newServer();
// A long interval: tests drive passes with `tick()`.
const worker = server.worker({ intervalMs: 3_600_000 });

test.after(() => worker.stop());

const ago = (ms) => new Date(Date.now() - ms).toISOString();
/** Ages an attempt: the verify window counts from `redirectedAt`, the reconcile wait from `updatedAt`. */
const backdate = h.age;
const verificationsOf = (attemptId) => h.find("payment-verifications", { attempt: { equals: attemptId } });
const tasksOf = (attemptId) => h.find("payment-tasks", { attempt: { equals: attemptId } });
const getTask = (id) => h.payload.findByID({ collection: "payment-tasks", id, depth: 0 });
const refund = (invoiceId, body) => h.adminPost("payment-invoices", "refund", invoiceId, h.admin, body);
const ctxFor = (attemptId, authority) => ({
  credentials: credentialsInput,
  mode: "sandbox",
  attempt: { id: attemptId, authority },
  amount: money(1_000_000),
  callbackUrl: "https://api.example.test/payment/callback",
  fetch,
  signal: AbortSignal.timeout(1_000),
  logger: log.logger,
});

/** A `type` attempt the API verified and then died before recording: the attempt is `verifying`. */
async function abandonedVerifying(type = "mock") {
  const attempt = await h.verifying({ type, methodData: { credentialsInput } });

  await backdate(attempt.attemptId, 120_000);

  return attempt;
}

/** A paid invoice of `type`. */
async function paidInvoice(type) {
  const attempt = await abandonedVerifying(type);

  await worker.tick();
  assert.equal((await h.getInvoice(attempt.invoiceId)).status, "paid");

  return attempt;
}

/** Moves a queued task's `runAfter` to `ms` from now (negative: due already). */
const runTaskIn = (id, ms) => h.setColumns("payment-tasks", id, { runAfter: new Date(Date.now() + ms).toISOString() });

test("an attempt left verifying after the API died is paid after one tick", async () => {
  const { attemptId, invoiceId } = await abandonedVerifying();

  await worker.tick();

  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal((await verificationsOf(attemptId)).length, 1);
});

test("a verified attempt whose record failed is re-verified through inquiry and paid", async () => {
  const { attemptId, invoiceId, authority } = await abandonedVerifying();

  // The callback's verify reached the provider; its recordVerification never landed.
  assert.equal((await mock.verify(ctxFor(attemptId, authority))).status, "paid");
  await worker.tick();

  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
});

test("a redirected attempt goes through beginVerify, then inquiry, and is paid", async () => {
  const { attemptId } = await h.redirected({ methodData: { credentialsInput } });

  await backdate(attemptId, 120_000);
  await worker.tick();

  assert.equal((await h.getAttempt(attemptId)).status, "paid");
});

test("without inquiry, verify is called while the verify window is open", async () => {
  const { attemptId } = await h.redirected({ type: "mock-noinq", methodData: { credentialsInput } });
  const before = calls.verify;

  await backdate(attemptId, 120_000);
  await worker.tick();

  assert.equal(calls.verify, before + 1);
  assert.equal((await h.getAttempt(attemptId)).status, "paid");
});

test("a redirected attempt with no inquiry past its verify window fails with VERIFY_WINDOW_MISSED", async () => {
  const { attemptId, invoiceId } = await h.redirected({ type: "mock-noinq", methodData: { credentialsInput } });
  const before = { verify: calls.verify, logs: log.entries.length };

  await backdate(attemptId, 700_000);
  await worker.tick();

  const attempt = await h.getAttempt(attemptId);

  assert.equal(attempt.status, "failed");
  assert.equal(attempt.failureCode, "VERIFY_WINDOW_MISSED");
  assert.equal(calls.verify, before.verify, "the provider is not asked once its window closed");
  assert.equal((await h.getInvoice(invoiceId)).status, "open");

  const missed = log.entries.slice(before.logs).find((entry) => entry.event === "payment.attempt.verify_window_missed");

  assert.ok(missed, "the missed window is logged");
  assert.equal(missed.level, "error");
  assert.equal(missed.attemptId, attemptId);
});

test("a verifying attempt with no inquiry past its verify window is verified once more, not failed", async () => {
  const { attemptId, invoiceId, authority } = await abandonedVerifying("mock-noinq");

  // The callback's verify succeeded at the provider before the API died.
  assert.equal((await mock.verify(ctxFor(attemptId, authority))).status, "paid");
  await backdate(attemptId, 700_000);
  await worker.tick();

  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
});

test("without inquiry, a not-paid answer inside the verify window is retryable; past it the attempt fails", async () => {
  const { attemptId } = await h.redirected({ type: "mock-noinq", methodData: { credentialsInput } });

  scenarios[attemptId] = "failed";

  // The customer may still be on the provider's page: a callback-less verify that says not paid is not final.
  for (let pass = 0; pass < 2; pass += 1) {
    await backdate(attemptId, 120_000);
    await worker.tick();

    assert.equal((await h.getAttempt(attemptId)).status, "verifying", `pass ${pass + 1}`);
    assert.equal((await verificationsOf(attemptId)).length, 0);
  }

  // Moving `updatedAt` on every retry must not push the window back: it counts from `redirectedAt`.
  await backdate(attemptId, 700_000);
  await worker.tick();

  const attempt = await h.getAttempt(attemptId);

  assert.equal(attempt.status, "failed");
  assert.equal(attempt.failureCode, "mock-failed");
});

test("a BNPL amount mismatch queues a cancel for the verified amount, and the worker sends it", async () => {
  const items = [{ id: "a", title: "Item A", quantity: 1, unitPrice: money(1_000_000) }];
  const { attemptId } = await h.verifying({ type: "mock-bnpl", items, methodData: { credentialsInput } });

  scenarios[attemptId] = "mismatch";
  await backdate(attemptId, 120_000);
  await worker.tick();

  const attempt = await h.getAttempt(attemptId);

  assert.equal(attempt.status, "failed");
  assert.equal(attempt.failureCode, "AMOUNT_MISMATCH");

  const [task] = await tasksOf(attemptId);

  assert.equal(task.kind, "cancel");
  assert.deepEqual(task.payload.amount, money(999_999));
  assert.equal(task.status, "succeeded");
  assert.deepEqual(bnplCancels.find((c) => c.attemptId === attemptId)?.amount, money(999_999));
});

test("a success without verifiedAmount is never recorded as a mismatch, by the reconciler or the callback", async () => {
  const stuck = await abandonedVerifying("mock-bare");
  const before = log.entries.length;

  await worker.tick();

  assert.equal((await h.getAttempt(stuck.attemptId)).status, "verifying");
  assert.equal((await verificationsOf(stuck.attemptId)).length, 0);

  const missing = log.entries.slice(before).find((e) => e.event === "payment.provider.verified_amount_missing" && e.attemptId === stuck.attemptId);

  assert.equal(missing?.level, "error");

  const fresh = await h.redirected({ type: "mock-bare", methodData: { credentialsInput } });
  const response = await server.handleCallback(
    fresh.attemptId,
    new Request(`https://api.example.test/payment/callback/${fresh.attemptId}?status=success&authority=${fresh.authority}`),
  );

  assert.equal(new URL(response.headers.get("Location")).searchParams.get("status"), "pending");
  assert.equal((await h.getAttempt(fresh.attemptId)).status, "verifying");
  assert.equal((await verificationsOf(fresh.attemptId)).length, 0);
});

test("an inquiry that times out leaves the attempt verifying, with nothing recorded", async () => {
  const { attemptId } = await abandonedVerifying();

  scenarios[attemptId] = "timeout";
  await worker.tick();

  assert.equal((await h.getAttempt(attemptId)).status, "verifying");
  assert.equal((await verificationsOf(attemptId)).length, 0);

  delete scenarios[attemptId];
  await backdate(attemptId, 120_000);
  await worker.tick();
  assert.equal((await h.getAttempt(attemptId)).status, "paid", "the next run closes it");
});

test("a provider refund's cancel task succeeds and the invoice becomes refunded", async () => {
  const { attemptId, invoiceId } = await paidInvoice("mock-cancel");
  const r = await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });

  assert.equal(r.status, 200, JSON.stringify(r.body));
  await worker.tick();

  const [task] = await tasksOf(attemptId);

  assert.equal(task.status, "succeeded");
  assert.equal(task.result.refNumber, "c-1");
  assert.equal(JSON.stringify(task.result).includes(MERCHANT), false, "provider data is redacted");

  const invoice = await h.getInvoice(invoiceId);

  assert.equal(invoice.status, "refunded");
  assert.deepEqual(invoice.refundedAmount, invoice.paidAmount);
  assert.equal(JSON.stringify(log.entries).includes(MERCHANT), false, "credentials never reach the log");
});

test("a thrown task is retried, backed off in CMS by 2^tries x 30 s", async () => {
  const { invoiceId, attemptId } = await paidInvoice("mock-cancel");

  cancelPlan.push("throw", "succeeded");
  await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });

  const before = calls.cancel;

  await worker.tick();

  let [task] = await tasksOf(attemptId);

  assert.equal(calls.cancel, before + 1);
  assert.equal(task.status, "queued");
  assert.equal(task.tries, 1);
  assert.equal(task.lastError, "GATEWAY_ERROR");

  const wait = Date.parse(task.runAfter) - Date.now();

  assert.ok(wait > 50_000 && wait <= 60_000, `runAfter is about 60 s out, got ${wait} ms`);

  // Inside the backoff CMS does not hand the task out at all, so the provider is not called.
  await worker.tick();
  assert.equal(calls.cancel, before + 1);
  assert.equal((await getTask(task.id)).status, "queued");

  await runTaskIn(task.id, 59_000);
  await worker.tick();
  assert.equal(calls.cancel, before + 1);

  await runTaskIn(task.id, -1_000);
  await worker.tick();
  assert.equal(calls.cancel, before + 2);
  task = await getTask(task.id);
  assert.equal(task.status, "succeeded");
  assert.equal((await h.getInvoice(invoiceId)).status, "refunded");
});

test("a pending task result is a retry; a failed result fails the task and the refund", async () => {
  const pending = await paidInvoice("mock-cancel");

  cancelPlan.push("pending");
  await refund(pending.invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });
  await worker.tick();

  const [polled] = await tasksOf(pending.attemptId);

  assert.equal(polled.status, "queued");
  assert.equal(polled.tries, 1);

  const refused = await paidInvoice("mock-cancel");

  await refund(refused.invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });
  // The first invoice's task is backed off in CMS; only the new one reaches the provider.
  cancelPlan.push("failed");
  await worker.tick();

  const [failed] = await tasksOf(refused.attemptId);

  assert.equal(failed.status, "failed");
  assert.equal(failed.lastError, "mock-cancel-refused");

  const [row] = await h.find("payment-refunds", { invoice: { equals: refused.invoiceId } });

  assert.equal(row.status, "failed");
  assert.equal((await h.getInvoice(refused.invoiceId)).status, "paid");
});

test("a task answer without a usable status is tried again, not failed", async () => {
  const { attemptId, invoiceId } = await paidInvoice("mock-cancel");

  await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });
  cancelPlan.push("done");
  await worker.tick();

  const [task] = await tasksOf(attemptId);

  assert.equal(task.status, "queued");
  assert.equal(task.lastError, "GATEWAY_ERROR");
  assert.notEqual((await h.getInvoice(invoiceId)).status, "refunded");

  await runTaskIn(task.id, -1_000);
  await worker.tick();
  assert.equal((await getTask(task.id)).status, "succeeded");
});

test("a deliver task passes the delivery to the adapter and the invoice becomes delivered", async () => {
  const attempt = await h.verifying({ type: "mock-deliver", providerRef: { requiresDelivery: true }, methodData: { credentialsInput } });

  await backdate(attempt.attemptId, 120_000);
  await worker.tick();
  assert.equal((await h.getInvoice(attempt.invoiceId)).delivery.status, "pending");

  const deliveredAt = new Date("2026-12-01T10:00:00.000Z");

  await markDelivered(await h.req(), attempt.invoiceId, { deliveredAt, invoiceNumber: "INV-9", products: ["کتاب"] });
  await worker.tick();

  const delivery = calls.deliver.at(-1);

  assert.ok(delivery.deliveredAt instanceof Date);
  assert.equal(delivery.deliveredAt.toISOString(), deliveredAt.toISOString());
  assert.equal(delivery.invoiceNumber, "INV-9");
  assert.deepEqual(delivery.products, ["کتاب"]);
  assert.equal((await h.getInvoice(attempt.invoiceId)).delivery.status, "delivered");
});

test("51 unresolved attempts do not keep a newer stuck attempt from being reconciled", async () => {
  const unresolved = [];

  for (let i = 0; i < 51; i += 1) {
    const { attemptId } = await h.verifying({ methodData: { credentialsInput } });

    scenarios[attemptId] = "pending";
    await backdate(attemptId, 300_000);
    unresolved.push(attemptId);
  }

  const newer = await abandonedVerifying();

  await worker.tick();
  await worker.tick();

  assert.equal((await h.getAttempt(newer.attemptId)).status, "paid");

  const rows = await h.find("payment-attempts", { id: { in: unresolved } });

  assert.equal(rows.length, 51);
  assert.ok(rows.every((row) => row.status === "verifying"), "unresolved attempts keep their status");
  assert.equal(await h.count("payment-verifications", { attempt: { in: unresolved } }), 0);
  assert.ok(rows.every((row) => Date.parse(row.updatedAt) > Date.now() - 60_000), "each unresolved attempt was touched");
});

test("51 attempts whose method was deleted and 51 with no API adapter do not keep a newer stuck attempt from being reconciled", async () => {
  const methodMissing = [];
  const adapterMissing = [];

  for (let i = 0; i < 51; i += 1) {
    const orphan = await h.verifying({ methodData: { credentialsInput } });

    await h.setColumns("payment-attempts", orphan.attemptId, { method: null, updatedAt: ago(300_000) });
    methodMissing.push(orphan.attemptId);

    const unserved = await h.verifying({ type: "mock-orphan", methodData: { credentialsInput } });

    await backdate(unserved.attemptId, 300_000);
    adapterMissing.push(unserved.attemptId);
  }

  const newer = await abandonedVerifying();
  const before = log.entries.length;
  const cmsBefore = h.logs.length;

  await worker.tick();
  await worker.tick();
  await worker.tick();

  assert.equal((await h.getAttempt(newer.attemptId)).status, "paid");

  const stuck = await h.find("payment-attempts", { id: { in: [...methodMissing, ...adapterMissing] } });

  assert.equal(stuck.length, 102);
  assert.ok(stuck.every((row) => row.status === "verifying"), "skipped attempts keep their status");
  assert.ok(stuck.every((row) => Date.parse(row.updatedAt) > Date.now() - 60_000), "each skipped attempt was touched");
  assert.equal(await h.count("payment-verifications", { attempt: { in: [...methodMissing, ...adapterMissing] } }), 0);

  const adapterAlert = log.entries.slice(before).find((e) => e.event === "payment.attempt.adapter_missing" && adapterMissing.includes(e.attemptId));
  const methodAlert = h.logs.slice(cmsBefore).find((e) => e.event === "payment.attempt.method_missing" && methodMissing.includes(e.attemptId));

  assert.equal(adapterAlert?.level, "error");
  assert.equal(adapterAlert.provider, "mock-orphan");
  assert.equal(methodAlert?.level, "error");
  assert.equal(JSON.stringify([adapterAlert, methodAlert]).includes(MERCHANT), false);
});

test("an attempt unresolved over 24 h past its verify deadline is logged as an error each pass", async () => {
  const { attemptId } = await h.verifying({ methodData: { credentialsInput } });

  scenarios[attemptId] = "pending";
  await backdate(attemptId, 2 * 24 * 3_600_000);

  const before = log.entries.length;

  await worker.tick();

  const alert = log.entries.slice(before).find((e) => e.event === "payment.attempt.unresolved" && e.attemptId === attemptId);

  assert.equal(alert?.level, "error");
  assert.equal(alert.provider, "mock");
  assert.ok(alert.ageMs > 24 * 3_600_000);
  assert.equal(JSON.stringify(alert).includes(MERCHANT), false);
  assert.equal((await h.getAttempt(attemptId)).status, "verifying");
});

test("a thrown inquiry or task is logged as the error's name and code only", async () => {
  const before = log.entries.length;

  await abandonedVerifying("mock-boom");

  const attempt = await paidInvoice("mock-cancel");

  cancelPlan.push("throw");
  assert.equal((await refund(attempt.invoiceId, { baseAmount: money(1_000_000), reason: "boom", mode: "provider" })).status, 200);
  await worker.tick();

  const entries = log.entries.slice(before);
  const inquiry = entries.find((e) => e.event === "payment.provider.inquiry_failed" && e.provider === "mock-boom");
  const task = entries.find((e) => e.event === "payment.provider.task_failed" && e.provider === "mock-cancel");

  assert.ok(inquiry && task);
  assert.equal("err" in inquiry || "err" in task, false);
  assert.deepEqual(inquiry.error, { name: "Error" });
  assert.deepEqual(task.error, { name: "Error", code: "ECONNRESET" });
  assert.equal(JSON.stringify(entries).includes(MERCHANT), false);
});

test("stop during a pass starts no new adapter call", async () => {
  // Three queued cancels; the first call blocks until released.
  const paid = [await paidInvoice("mock-cancel"), await paidInvoice("mock-cancel"), await paidInvoice("mock-cancel")];

  // Created after every pass above, which would have run them.
  for (const { attemptId } of paid) {
    await h.payload.create({ collection: "payment-tasks", data: { kind: "cancel", attempt: Number(attemptId), status: "queued", tries: 0, payload: { reason: "stop-test" } } });
  }

  const before = calls.cancel;
  let release;

  gate.promise = new Promise((resolve) => {
    release = resolve;
  });

  const stopping = newServer().worker({ intervalMs: 3_600_000 });
  const pass = stopping.tick();

  while (calls.cancel === before) await sleep(5);

  const stopped = stopping.stop();

  release();
  gate.promise = undefined;
  await Promise.all([pass, stopped]);

  assert.equal(calls.cancel, before + 1, "the batch is abandoned after the call in flight");
});

test("stop() resolves and no pass runs after it", async () => {
  const real = createServiceClient(h.payload, h.serviceToken);
  let passes = 0;
  // The client tree is frozen, so the count wraps a copy of it.
  const counted = {
    payment: {
      ...real.payment,
      listStuckAttempts: (...args) => {
        passes += 1;

        return real.payment.listStuckAttempts(...args);
      },
    },
  };
  const looping = newServer(counted).worker({ intervalMs: 10 });

  looping.start();
  await sleep(200);
  await looping.stop();

  const stoppedAt = passes;

  assert.ok(stoppedAt >= 2, `expected passes on the interval, got ${stoppedAt}`);
  await sleep(100);
  await looping.tick();
  assert.equal(passes, stoppedAt);
});

test("a worker does nothing until start() is called, and tick() still runs a pass", async () => {
  const real = createServiceClient(h.payload, h.serviceToken);
  let passes = 0;
  const counted = {
    payment: {
      ...real.payment,
      listStuckAttempts: (...args) => {
        passes += 1;

        return real.payment.listStuckAttempts(...args);
      },
    },
  };
  const idle = newServer(counted).worker({ intervalMs: 10 });

  await sleep(100);
  assert.equal(passes, 0, "no pass is scheduled before start()");

  await idle.tick();
  assert.equal(passes, 1);
  await idle.stop();
});

test("server.startWorker no longer exists", () => {
  assert.equal(server.startWorker, undefined);
});
