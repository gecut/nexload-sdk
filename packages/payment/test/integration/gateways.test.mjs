import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { snapppayDescriptor, zibalDescriptor } from "../../dist/index.js";
import { createInvoice } from "../../dist/payload/index.js";
import { snapppayAdapter, zibalAdapter } from "../../dist/server/adapters/index.js";
import { createPaymentServer } from "../../dist/server/index.js";

import { connectionLost, fakeSnapppay } from "../fake-snapppay.mjs";
import { createServiceClient } from "./fixture.mjs";
import { money, setup } from "./verify-helpers.mjs";

// Zibal and SnappPay against the real CMS, with a stand-in for each provider.
const h = await setup({ methodTypes: [zibalDescriptor, snapppayDescriptor] });

test.after(() => h.destroy());

const CALLBACK_URL = "https://api.example.test/payment/callback";
const ownerId = String(h.owner.id);
const customer = { mobile: "09120000000" };
const credentials = {
  zibal: { merchant: "merchant-secret-77" },
  snapppay: { baseUrl: "https://api.snapppay.test", clientId: "client-9", clientSecret: "secret-8812", username: "user-9", password: "password-8813" },
};
const items = [
  { id: "sku-1", title: "A", quantity: 2, unitPrice: money(300_000) },
  { id: "sku-2", title: "B", quantity: 1, unitPrice: money(400_000) },
];
const amount = money(1_000_000);

/** A stand-in for Zibal: each session has the status that a test gives it. */
const sessions = new Map();

function zibal(path, body) {
  if (path === "/v1/request") {
    const trackId = 9_000_000 + sessions.size;

    sessions.set(trackId, { status: -1, amount: body.amount, orderId: body.orderId, refNumber: 555, cardNumber: "603799******1234" });

    return { result: 100, trackId };
  }

  const session = sessions.get(body.trackId);

  if (!session) return { result: 203 };
  if (path === "/v1/inquiry") return { result: 100, ...session };
  if (session.status === 1) return { result: 201 };
  if (session.status !== 2) return { result: 202 };
  session.status = 1;

  return { result: 100, ...session };
}

const provider = fakeSnapppay();
const log = createTestLogger({ level: "debug" });
const cms = createServiceClient(h.payload, h.serviceToken);
const server = createPaymentServer({
  cms,
  sealPrivateKeys: [h.keys.privateKey],
  callbackUrl: CALLBACK_URL,
  resultUrl: "https://shop.example.test/payment/result",
  adapters: [zibalAdapter, snapppayAdapter()],
  logger: log.logger,
  fetch: async (url, init) => {
    const { hostname, pathname } = new URL(url);

    return hostname === "gateway.zibal.ir" ? Response.json(zibal(pathname, JSON.parse(init.body))) : provider.fetch(url, init);
  },
});
const worker = server.worker({ intervalMs: 3_600_000 });

test.after(() => worker.stop());

let seq = 0;

async function started(type) {
  seq += 1;

  const method = await h.payload.create({ collection: "payment-methods", data: { type, title: type, isEnabled: true, mode: "live", credentialsInput: credentials[type] } });
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: `g-${seq}` }, owner: h.owner.id, amount, items });
  const { attemptId, redirect } = await server.start({ invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey: `g-${seq}`, expectedPayable: amount, customer });
  const attempt = await h.getAttempt(attemptId);

  return { attemptId, invoiceId: invoice.id, redirect, authority: attempt.authority, attempt };
}

const get = (attemptId, query) => new Request(`${CALLBACK_URL}/${attemptId}?${new URLSearchParams(query)}`);
const post = (attemptId, fields) => new Request(`${CALLBACK_URL}/${attemptId}`, { method: "POST", body: new URLSearchParams(fields) });
const resultOf = async (attemptId, request) => new URL((await server.handleCallback(attemptId, request)).headers.get("Location")).searchParams.get("status");

/** Lets the worker ask about an attempt now. */
async function reconcile(attemptId) {
  await h.setColumns("payment-attempts", attemptId, { nextReconcileAt: new Date(Date.now() - 1_000).toISOString() });
  await worker.tick();
}

async function assertPaid({ attemptId, invoiceId }) {
  assert.equal((await h.getAttempt(attemptId)).status, "paid");

  const invoice = await h.getInvoice(invoiceId);

  assert.equal(invoice.status, "paid");
  assert.equal(await h.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }] }), 1);
}

test("Zibal: a payment with its callback", async () => {
  const payment = await started("zibal");
  const trackId = Number(payment.authority);

  assert.deepEqual(payment.redirect, { method: "GET", url: `https://gateway.zibal.ir/start/${trackId}` });
  assert.equal(sessions.get(trackId).orderId, payment.attemptId);
  assert.equal(await resultOf(payment.attemptId, get(payment.attemptId, { trackId: "1", success: "1", status: "2" })), "error");

  sessions.get(trackId).status = 2;
  assert.equal(await resultOf(payment.attemptId, get(payment.attemptId, { trackId, success: "1", status: "2" })), "paid");
  await assertPaid(payment);

  const [verification] = await h.find("payment-verifications", { attempt: { equals: payment.attemptId } });

  assert.equal(verification.refNumber, "555");
  assert.equal(verification.cardMasked, "603799******1234");
});

test("Zibal: the worker verifies a payment whose callback was lost", async () => {
  const payment = await started("zibal");

  sessions.get(Number(payment.authority)).status = 2;
  await reconcile(payment.attemptId);
  await assertPaid(payment);
});

test("Zibal: a customer who cancels, and one who is still on the page", async () => {
  const payment = await started("zibal");
  const session = sessions.get(Number(payment.authority));

  session.status = 5;
  await reconcile(payment.attemptId);
  assert.equal((await h.getAttempt(payment.attemptId)).status, "redirected");

  session.status = 3;
  assert.equal(await resultOf(payment.attemptId, get(payment.attemptId, { trackId: payment.authority, success: "0", status: "3" })), "cancelled");
});

test("SnappPay: a payment with its callback, a partial refund, then the rest", async () => {
  const payment = await started("snapppay");
  const { transactionId } = [...provider.payments.values()].at(-1);
  const purchase = [...provider.payments.values()].at(-1);

  assert.equal(payment.authority, transactionId);
  assert.equal(await resultOf(payment.attemptId, post(payment.attemptId, { transactionId, state: "OK", amount: "1000000" })), "paid");
  await assertPaid(payment);
  assert.equal(purchase.status, "SETTLE");

  const refund = async (body) => {
    const response = await h.adminPost("payment-invoices", "refund", payment.invoiceId, h.admin, { mode: "provider", reason: "test", ...body });

    assert.equal(response.status, 200, JSON.stringify(response.body));
    await worker.tick();
    assert.equal((await h.payload.findByID({ collection: "payment-refunds", id: response.body.refundId })).status, "succeeded");
  };

  await refund({ baseAmount: money(300_000), items: [{ id: "sku-1", quantity: 1 }] });
  assert.deepEqual([purchase.status, purchase.amount], ["SETTLE", 700_000]);
  assert.equal((await h.getInvoice(payment.invoiceId)).status, "partially-refunded");

  await refund({ baseAmount: money(700_000), items: [{ id: "sku-1", quantity: 1 }, { id: "sku-2", quantity: 1 }] });
  assert.equal(purchase.status, "CANCEL");
  assert.equal((await h.getInvoice(payment.invoiceId)).status, "refunded");
});

test("SnappPay: the worker finishes a payment whose verify was lost, because the OK is kept", async () => {
  const payment = await started("snapppay");
  const { transactionId } = [...provider.payments.values()].at(-1);

  provider.steps.verify = [connectionLost(), connectionLost()];
  assert.equal(await resultOf(payment.attemptId, post(payment.attemptId, { transactionId, state: "OK" })), "pending");
  assert.equal((await h.getAttempt(payment.attemptId)).status, "verifying");
  await reconcile(payment.attemptId);
  await assertPaid(payment);
});

test("SnappPay: the worker finishes a payment when CMS could not take the result of the callback", async () => {
  const payment = await started("snapppay");

  // What is left when API ends between the two calls to CMS.
  await cms.payment.beginVerify({ attemptId: payment.attemptId, callbackRef: { returnedOk: true, paymentToken: "forged" } });

  const { status, providerRef } = await h.getAttempt(payment.attemptId);

  assert.equal(status, "verifying");
  assert.equal(providerRef.returnedOk, true);
  assert.notEqual(providerRef.paymentToken, "forged");
  await reconcile(payment.attemptId);
  await assertPaid(payment);
});

test("SnappPay: a refund that was done and whose answers are all lost never frees its amount", async () => {
  const payment = await started("snapppay");
  const purchase = [...provider.payments.values()].at(-1);

  assert.equal(await resultOf(payment.attemptId, post(payment.attemptId, { transactionId: payment.authority, state: "OK" })), "paid");
  provider.steps.update = [{ after: connectionLost() }];
  provider.steps.status = [undefined, connectionLost()];

  const refund = (body) => h.adminPost("payment-invoices", "refund", payment.invoiceId, h.admin, { reason: "test", baseAmount: money(300_000), items: [{ id: "sku-1", quantity: 1 }], ...body });
  const { body } = await refund({ mode: "provider" });
  const statusOf = async () => (await h.payload.findByID({ collection: "payment-refunds", id: body.refundId })).status;

  await worker.tick();
  assert.equal(purchase.amount, 700_000);
  for (let tries = 0; tries < 6; tries += 1) {
    const [task] = await h.find("payment-tasks", { and: [{ attempt: { equals: payment.attemptId } }, { kind: { equals: "update" } }] });

    provider.steps.token = [connectionLost()];
    await h.setColumns("payment-tasks", task.id, { runAfter: new Date(Date.now() - 1_000).toISOString() });
    await worker.tick();
    assert.notEqual(await statusOf(), "failed");
  }

  const [task] = await h.find("payment-tasks", { and: [{ attempt: { equals: payment.attemptId } }, { kind: { equals: "update" } }] });

  provider.steps.token = [];
  await h.setColumns("payment-tasks", task.id, { runAfter: new Date(Date.now() - 1_000).toISOString() });
  await worker.tick();
  assert.equal(await statusOf(), "succeeded");
  assert.equal(purchase.amount, 700_000);
});

test("Zibal: a customer who pays long after the start, and whose callback is lost", async () => {
  const payment = await started("zibal");

  await h.age(payment.attemptId, 120 * 60_000);
  await reconcile(payment.attemptId);
  assert.equal((await h.getAttempt(payment.attemptId)).status, "redirected");

  sessions.get(Number(payment.authority)).status = 2;
  await reconcile(payment.attemptId);
  await assertPaid(payment);
});

test("SnappPay: a customer who comes back without a payment", async () => {
  const payment = await started("snapppay");

  await reconcile(payment.attemptId);
  assert.equal((await h.getAttempt(payment.attemptId)).status, "redirected");
  assert.equal(await resultOf(payment.attemptId, post(payment.attemptId, { transactionId: payment.authority, state: "FAILED" })), "failed");
});

test("the list of methods has the texts of SnappPay, and why it is not available", async () => {
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: "g-list" }, owner: h.owner.id, amount, items });
  const find = async (input) => (await server.listMethods({ invoiceId: invoice.id, ownerId, ...input })).methods.find((method) => method.type === "snapppay");
  const shown = await find({ customer });

  assert.equal(shown.available, true);
  assert.deepEqual(shown.eligibility, { title: "۴ قسط", description: "بدون کارمزد" });
  assert.equal("sealedCredentials" in shown, false);

  const hidden = await find({});

  assert.deepEqual([hidden.available, hidden.eligibility], [false, { reason: "MOBILE_REQUIRED" }]);

  provider.steps.eligible = [connectionLost()];

  const failed = await find({ customer });

  assert.deepEqual([failed.available, "eligibility" in failed], [false, false]);
  assert.equal((await server.listMethods({ invoiceId: invoice.id, ownerId })).methods.some((method) => method.type === "zibal" && method.available && !("eligibility" in method)), true);
});

test("CMS refuses a surcharge for SnappPay, on create and on a change of either field", async () => {
  const create = (data) => h.payload.create({ collection: "payment-methods", data: { title: "x", mode: "live", ...data } });

  await assert.rejects(create({ type: "snapppay", adjustmentPercent: 1 }), { name: "ValidationError" });
  assert.equal((await create({ type: "snapppay", adjustmentPercent: -5 })).adjustmentPercent, -5);

  const zibalMethod = await create({ type: "zibal", adjustmentPercent: 5 });
  const update = (data) => h.payload.update({ collection: "payment-methods", id: zibalMethod.id, data });

  await assert.rejects(update({ type: "snapppay" }), { name: "ValidationError" });
  await update({ type: "snapppay", adjustmentPercent: 0 });
  await assert.rejects(update({ adjustmentPercent: 2 }), { name: "ValidationError" });
});

test("no log line and no stored row holds a credential, a mobile or a payment token of the customer", async () => {
  const rows = JSON.stringify([await h.find("payment-verifications"), await h.find("payment-tasks"), await h.find("payment-methods")]);
  const lines = JSON.stringify([log.entries, h.logs]);

  for (const secret of [credentials.zibal.merchant, credentials.snapppay.clientSecret, credentials.snapppay.password, "token-1", "9120000000"]) {
    assert.equal(rows.includes(secret), false, secret);
    assert.equal(lines.includes(secret), false, secret);
  }
});
