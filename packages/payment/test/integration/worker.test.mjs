import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapter, mockDescriptor, PaymentError } from "../../dist/index.js";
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
const bnplType = { ...mockDescriptor, type: "mock-bnpl", capabilities: { inquiry: true, cancel: true, deliver: true }, requiresItems: true };
/** Reports success without the verified amount, as a broken real adapter might. */
const bareType = { ...mockDescriptor, type: "mock-bare", capabilities: { inquiry: true } };
/** Registered in CMS only: the API server has no adapter for it. */
const orphanType = { ...mockDescriptor, type: "mock-orphan", capabilities: { inquiry: true } };
/** Its inquiry throws an error quoting a secret. */
const boomType = { ...mockDescriptor, type: "mock-boom", capabilities: { inquiry: true } };

/** Its inquiry answers as the test plans it. */
const planType = { ...mockDescriptor, type: "mock-plan", capabilities: { inquiry: true } };

const h = await setup({ methodTypes: [mockDescriptor, noInquiry, cancelType, deliverType, bnplType, bareType, orphanType, boomType, planType] });

test.after(() => h.destroy());

const scenarios = {};
const mock = mockAdapter({ scenarios });
const calls = { verify: 0, cancel: 0, deliver: [], previous: [] };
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
  cancel: async (ctx) => {
    calls.cancel += 1;
    calls.previous.push(ctx.previous);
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
  deliver: async (ctx) => {
    calls.deliver.push(ctx.delivery);

    return { status: "succeeded" };
  },
});
const bare = async () => ({ status: "already-verified", refNumber: "bare-1" });
const bareAdapter = defineAdapter(bareType, { ...impl, verify: bare, inquiry: bare });
const boomInquiry = async () => {
  throw new Error(`inquiry refused merchant ${MERCHANT}`);
};
const boomAdapter = defineAdapter(boomType, { ...impl, verify: mock.verify, inquiry: boomInquiry });

/** What the inquiry of `mock-plan` answers for an attempt. */
const planned = {};
const planAdapter = defineAdapter(planType, {
  ...impl,
  verify: mock.verify,
  inquiry: async (ctx) => {
    if (planned[ctx.attempt.id] === "throws") throw new Error("the provider is broken");
    if (planned[ctx.attempt.id] === "timeout") throw new PaymentError("GATEWAY_TIMEOUT");

    return { status: planned[ctx.attempt.id] };
  },
});

const log = createTestLogger({ level: "debug" });

function newServer(cms = createServiceClient(h.payload, h.serviceToken)) {
  return createPaymentServer({
    cms,
    sealPrivateKeys: [h.keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [mock, noInquiryAdapter, cancelAdapter, deliverAdapter, bnplAdapter, bareAdapter, boomAdapter, planAdapter],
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

/** A service client whose `payment` operations are replaced by what `make` returns for the real ones. The real tree is frozen. */
function clientWith(make) {
  const real = createServiceClient(h.payload, h.serviceToken);

  return { payment: { ...real.payment, ...make(real.payment) } };
}

test("a redirected attempt is paid without a move to verifying", async () => {
  const { attemptId, invoiceId } = await h.redirected({ methodData: { credentialsInput } });
  const begun = [];
  const direct = newServer(
    clientWith((real) => ({
      beginVerify: (input, init) => {
        begun.push(input.attemptId);

        return real.beginVerify(input, init);
      },
    })),
  ).worker();

  await backdate(attemptId, 120_000);
  await direct.tick();
  await direct.stop();

  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.deepEqual(begun, []);
});

test("asking the provider leaves the customer's payment open", async () => {
  const attempt = await h.redirected({ methodData: { credentialsInput } });

  scenarios[attempt.attemptId] = "pending";
  await backdate(attempt.attemptId, 120_000);
  await worker.tick();

  assert.equal((await h.getAttempt(attempt.attemptId)).status, "redirected");
  // The customer goes back to the shop and pays again with the same key.
  assert.equal((await h.replay(attempt)).redirect.url, `https://mock.test/pay/${attempt.authority}`);
});

test("pending past the window ends an attempt that nobody returned from", async () => {
  const attempt = await h.redirected({ providerRef: { trace: "t-1" }, methodData: { credentialsInput } });

  scenarios[attempt.attemptId] = "pending";
  await backdate(attempt.attemptId, 26 * 60_000);
  await worker.tick();

  const ended = await h.getAttempt(attempt.attemptId);

  assert.equal(ended.status, "expired");
  assert.equal(ended.nextReconcileAt ?? null, null);
  assert.deepEqual(ended.providerRef, { trace: "t-1" });
  assert.equal((await h.getInvoice(attempt.invoiceId)).status, "open");
  assert.equal((await verificationsOf(attempt.attemptId)).length, 0);

  // Any other unfinished answer says nothing about the payment, however old the attempt is.
  const unclear = {};

  for (const answer of ["retryable", "throws", "timeout"]) {
    const { attemptId } = await h.redirected({ type: "mock-plan", methodData: { credentialsInput } });

    planned[attemptId] = answer;
    unclear[answer] = attemptId;
    await backdate(attemptId, 26 * 60_000);
  }

  // A callback came for this one, so only a final answer ends it.
  const returned = await h.verifying({ methodData: { credentialsInput } });

  scenarios[returned.attemptId] = "pending";
  await backdate(returned.attemptId, 10 * 24 * 60 * 60_000);
  await worker.tick();

  for (const [answer, attemptId] of Object.entries(unclear)) {
    const row = await h.getAttempt(attemptId);

    assert.equal(row.status, "redirected", answer);
    assert.equal(row.reconcileTries, 1, `${answer}: asked, and asked again later`);
  }
  assert.equal((await h.getAttempt(returned.attemptId)).status, "verifying");
});

test("an adapter without inquiry does not fail an attempt whose callback just arrived", async () => {
  const { attemptId, invoiceId } = await h.redirected({ type: "mock-noinq", methodData: { credentialsInput } });
  const racing = newServer(
    clientWith((real) => ({
      listStuckAttempts: async (...args) => {
        const listed = await real.listStuckAttempts(...args);

        assert.equal(listed.attempts.find((a) => a.attemptId === attemptId)?.status, "redirected");
        // The callback of a customer who comes back late.
        await h.begin(attemptId);

        return listed;
      },
    })),
  ).worker();
  const before = log.entries.length;

  await backdate(attemptId, 26 * 60_000);
  await racing.tick();
  await racing.stop();

  assert.equal((await h.getAttempt(attemptId)).status, "verifying");
  assert.equal(await h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onAttemptFailed" } }] }), 0);
  assert.equal(log.entries.slice(before).some((e) => e.event === "payment.attempt.verify_window_missed"), false);
});

test("a payment confirmed after its attempt ended is recorded when CMS is back", async () => {
  for (const type of ["mock", "mock-noinq"]) {
    for (const failure of ["cms", "timeout"]) {
      const label = `${type}, ${failure}`;
      const { attemptId, invoiceId, authority } = await h.redirected({ type, methodData: { credentialsInput } });

      await h.record(attemptId, { status: "cancelled" });
      if (failure === "timeout") scenarios[attemptId] = "timeout";

      const through = newServer(
        clientWith((real) => ({
          recordVerification: async (...args) => {
            if (failure === "cms") throw new Error("CMS is down");

            return real.recordVerification(...args);
          },
        })),
      );
      const url = `https://api.example.test/payment/callback/${attemptId}?status=success&authority=${authority}`;
      const response = await through.handleCallback(attemptId, new Request(url));

      assert.equal(new URL(response.headers.get("Location")).searchParams.get("status"), "pending", label);
      assert.equal((await h.getAttempt(attemptId)).status, "cancelled", label);

      delete scenarios[attemptId];
      await h.setColumns("payment-attempts", attemptId, { nextReconcileAt: ago(1_000) });
      await worker.tick();

      assert.equal((await h.getAttempt(attemptId)).status, "paid", label);
      assert.equal((await h.getInvoice(invoiceId)).status, "paid", label);
      assert.equal(await h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] }), 1, label);
    }
  }
});

test("a refusal after a callback on an ended attempt is final, with and without inquiry", async () => {
  for (const type of ["mock", "mock-noinq"]) {
    for (const answer of ["failed", "cancelled"]) {
      const { attemptId } = await h.redirected({ type, methodData: { credentialsInput } });

      await h.record(attemptId, { status: "cancelled" });
      await h.begin(attemptId);
      scenarios[attemptId] = answer;
      await h.setColumns("payment-attempts", attemptId, { nextReconcileAt: ago(1_000) });
      await worker.tick();

      const row = await h.getAttempt(attemptId);

      assert.equal(row.status, "cancelled", `${type}, ${answer}`);
      assert.equal(row.nextReconcileAt ?? null, null, `${type}, ${answer}: nobody asks again`);
    }
  }
});

test("an attempt that CMS refuses to record gives up its slot", async () => {
  const { attemptId } = await abandonedVerifying();
  const sent = [];
  const failing = newServer(
    clientWith((real) => ({
      recordVerification: async (input, init) => {
        if (input.attemptId === attemptId) {
          sent.push(input.result.status);
          if (input.result.status === "paid") throw new Error("the row cannot be written");
        }

        return real.recordVerification(input, init);
      },
    })),
  ).worker();
  const before = log.entries.length;

  await failing.tick();
  await failing.stop();

  assert.deepEqual(sent, ["paid", "paid", "retryable"], "a confirmed payment is sent twice before its slot is given up");

  const row = await h.getAttempt(attemptId);

  assert.equal(row.status, "verifying");
  assert.ok(Date.parse(row.nextReconcileAt) > Date.now());
  assert.equal(log.entries.slice(before).filter((e) => e.event === "payment.reconcile.attempt_failed" && e.attemptId === attemptId).length, 1);

  await backdate(attemptId, 120_000);
  await worker.tick();
  assert.equal((await h.getAttempt(attemptId)).status, "paid");
});

test("a confirmed payment whose reply from CMS was lost is booked once", async () => {
  const { attemptId, invoiceId } = await abandonedVerifying();
  const sent = [];
  const lossy = newServer(
    clientWith((real) => ({
      recordVerification: async (input, init) => {
        const answer = await real.recordVerification(input, init);

        if (input.attemptId !== attemptId) return answer;
        sent.push(answer.attemptStatus);
        if (sent.length === 1) throw new Error("connection reset");

        return answer;
      },
    })),
  ).worker();

  await lossy.tick();
  await lossy.stop();

  assert.deepEqual(sent, ["paid", "paid"]);
  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal(await h.count("payment-verifications", { attempt: { equals: attemptId } }), 1);
  assert.equal(await h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] }), 1);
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

  // The window of 600 s is over, but its margin of 5 min is not: the customer may be on the way back.
  await backdate(attemptId, 700_000);
  await worker.tick();
  assert.equal((await h.getAttempt(attemptId)).status, "redirected");
  assert.equal(log.entries.slice(before.logs).some((entry) => entry.event === "payment.attempt.verify_window_missed"), false);

  await backdate(attemptId, 300_000);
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

test("a pending task result is a poll; a failed result fails the task and the refund", async () => {
  const pending = await paidInvoice("mock-cancel");

  cancelPlan.push("pending");
  await refund(pending.invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });
  await worker.tick();

  const [polled] = await tasksOf(pending.attemptId);

  assert.equal(polled.status, "queued");
  assert.equal(polled.tries, 0);
  assert.equal(polled.polls, 1);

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

test("a refund is not sent again when redact throws", async () => {
  const { attemptId, invoiceId } = await paidInvoice("mock-cancel");
  const before = calls.cancel;
  const broken = createPaymentServer({
    cms: createServiceClient(h.payload, h.serviceToken),
    sealPrivateKeys: [h.keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [
      defineAdapter(cancelType, {
        ...impl,
        verify: mock.verify,
        inquiry: mock.inquiry,
        cancel: cancelAdapter.cancel,
        redact: () => {
          throw new Error(`cannot redact ${MERCHANT}`);
        },
      }),
    ],
    logger: log.logger,
  }).worker();

  await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });
  await broken.tick();
  await broken.stop();

  const [task] = await tasksOf(attemptId);

  assert.equal(calls.cancel, before + 1);
  assert.equal(task.status, "succeeded");
  assert.equal(task.result.providerData, undefined);
  assert.equal((await h.getInvoice(invoiceId)).status, "refunded");
  assert.equal(JSON.stringify(log.entries).includes(MERCHANT), false);
});

test("the adapter gets its last pending answer, without what redact removed", async () => {
  const { attemptId, invoiceId } = await paidInvoice("mock-cancel");

  await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });
  cancelPlan.push("pending", "succeeded");
  await worker.tick();
  assert.equal(calls.previous.at(-1), undefined);

  const [task] = await tasksOf(attemptId);

  await runTaskIn(task.id, -1_000);
  await worker.tick();
  assert.deepEqual(calls.previous.at(-1), { refNumber: "c-1", providerData: { merchant: "[redacted]" } });
  assert.equal((await h.getInvoice(invoiceId)).status, "refunded");
});

test("a server that lost the adapter does not fail a refund that the provider accepted", async () => {
  const { attemptId, invoiceId } = await paidInvoice("mock-cancel");

  await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });
  cancelPlan.push("pending");
  await worker.tick();

  const [{ id }] = await tasksOf(attemptId);
  const before = log.entries.length;
  const bare = createPaymentServer({
    cms: createServiceClient(h.payload, h.serviceToken),
    sealPrivateKeys: [h.keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [mock],
    logger: log.logger,
  }).worker();

  await runTaskIn(id, -1_000);
  await bare.tick();
  await bare.stop();

  const task = await getTask(id);
  const [row] = await h.find("payment-refunds", { invoice: { equals: invoiceId } });

  assert.equal(task.status, "queued");
  assert.equal(task.lastError, "METHOD_UNAVAILABLE");
  assert.equal(task.result.refNumber, "c-1");
  assert.equal(row.status, "queued");

  const blocked = log.entries.slice(before).filter((entry) => entry.event === "payment.provider.task_blocked");

  assert.deepEqual(blocked.map((entry) => [entry.level, entry.taskId, entry.code]), [["error", String(id), "METHOD_UNAVAILABLE"]]);
});

test("a delivery behind the cancel of its purchase in one batch is not sent", async () => {
  const items = [{ id: "a", title: "Item A", quantity: 1, unitPrice: money(1_000_000) }];
  const { attemptId, invoiceId } = await h.verifying({ type: "mock-bnpl", items, providerRef: { requiresDelivery: true }, methodData: { credentialsInput } });

  await backdate(attemptId, 120_000);
  await worker.tick();
  await refund(invoiceId, { baseAmount: money(1_000_000), reason: "Order cancelled", mode: "provider" });
  await markDelivered(await h.req(), invoiceId, { deliveredAt: new Date(), invoiceNumber: "INV-10", products: ["کتاب"] });

  const before = calls.deliver.length;

  await worker.tick();
  assert.equal((await h.getInvoice(invoiceId)).status, "refunded");

  const task = (await tasksOf(attemptId)).find(({ kind }) => kind === "deliver");

  // Its lease runs out, and the next pass ends it.
  await h.setColumns("payment-tasks", task.id, { claimedAt: ago(3_600_000) });
  await worker.tick();
  assert.equal(calls.deliver.length, before);
  assert.equal((await getTask(task.id)).lastError, "PURCHASE_CANCELLED");
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "not-required");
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

test("an attempt unresolved over 24 h past its verify deadline is named in one error line of the pass", async () => {
  const { attemptId } = await h.verifying({ methodData: { credentialsInput } });

  scenarios[attemptId] = "pending";
  await backdate(attemptId, 2 * 24 * 3_600_000);

  const before = log.entries.length;

  await worker.tick();

  const alerts = log.entries.slice(before).filter((e) => e.event === "payment.attempt.unresolved");

  assert.equal(alerts.length, 1);

  const [alert] = alerts;

  assert.equal(alert.level, "error");
  assert.ok(alert.attemptIds.includes(attemptId));
  assert.ok(alert.providers.includes("mock"));
  assert.ok(alert.oldestAgeMs > 24 * 3_600_000);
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

test("parallel tick calls share one pass", async () => {
  let passes = 0;
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const shared = newServer(
    clientWith((real) => ({
      listStuckAttempts: async (...args) => {
        passes += 1;
        if (passes === 1) await held;

        return real.listStuckAttempts(...args);
      },
    })),
  ).worker();
  const first = shared.tick();

  while (passes === 0) await sleep(2);

  const rest = Array.from({ length: 5 }, () => shared.tick());

  release();
  await Promise.all([first, ...rest]);
  assert.equal(passes, 2, "all five wait for one more pass");
  await shared.stop();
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
