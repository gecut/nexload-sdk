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

const h = await setup({ methodTypes: [mockDescriptor, noInquiry, cancelType, deliverType] });

test.after(() => h.destroy());

const scenarios = {};
const mock = mockAdapter({ scenarios });
const calls = { verify: 0, cancel: 0, deliver: [] };
/** What each `mock-cancel` call does: a TaskResult status, or `throw`. */
const cancelPlan = [];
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

    const next = cancelPlan.shift() ?? "succeeded";

    if (next === "throw") throw new Error("provider unreachable");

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

const log = createTestLogger({ level: "debug" });

function newServer(cms = createServiceClient(h.payload, h.serviceToken)) {
  return createPaymentServer({
    cms,
    sealPrivateKeys: [{ keyId: h.keys.keyId, privateKey: h.keys.privateKey }],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [mock, noInquiryAdapter, cancelAdapter, deliverAdapter],
    logger: log.logger,
    adapterTimeoutMs: 200,
  });
}

const server = newServer();
// A long interval: tests drive passes with `tick()`.
const worker = server.startWorker({ intervalMs: 3_600_000 });

test.after(() => worker.stop());

const ago = (ms) => new Date(Date.now() - ms).toISOString();
const backdate = (id, ms) => h.setColumns("payment-attempts", id, { updatedAt: ago(ms) });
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

/** Backdates a task's last report by `ms`, with its claim lease long run out. */
const ageTask = (id, ms) => h.setColumns("payment-tasks", id, { updatedAt: ago(ms), claimedAt: ago(600_000) });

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

test("a thrown task is retried, backed off by 2^tries x 30 s from its last report", async () => {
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

  // Inside the 60 s backoff: claimed, but the provider is not called.
  await worker.tick();
  assert.equal(calls.cancel, before + 1);

  // 59 s after the report, with the lease run out: still backed off.
  await ageTask(task.id, 59_000);
  await worker.tick();
  assert.equal(calls.cancel, before + 1);

  await ageTask(task.id, 61_000);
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
  // The first invoice's task is backed off; only the new one reaches the provider.
  cancelPlan.push("failed");
  await worker.tick();

  const [failed] = await tasksOf(refused.attemptId);

  assert.equal(failed.status, "failed");
  assert.equal(failed.lastError, "mock-cancel-refused");

  const [row] = await h.find("payment-refunds", { invoice: { equals: refused.invoiceId } });

  assert.equal(row.status, "failed");
  assert.equal((await h.getInvoice(refused.invoiceId)).status, "paid");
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
  const looping = newServer(counted).startWorker({ intervalMs: 10 });

  await sleep(200);
  await looping.stop();

  const stoppedAt = passes;

  assert.ok(stoppedAt >= 2, `expected passes on the interval, got ${stoppedAt}`);
  await sleep(100);
  await looping.tick();
  assert.equal(passes, stoppedAt);
});
