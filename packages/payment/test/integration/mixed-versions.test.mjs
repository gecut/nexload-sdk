import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapter, mockDescriptor } from "../../dist/index.js";
import { createInvoice, markDelivered } from "../../dist/payload/index.js";
import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

import { createServiceClient } from "./fixture.mjs";
import { oldClient, throughOldContract } from "./old-contract.mjs";
import { money, operationCode, paid, setup } from "./verify-helpers.mjs";

// API and CMS are deployed one after the other. Each payment that is open meanwhile must be recorded once, whichever
// side is new first.
const deliverType = { ...mockDescriptor, type: "mock-deliver", capabilities: { inquiry: true, deliver: true } };
const h = await setup({ methodTypes: [mockDescriptor, deliverType] });

test.after(() => h.destroy());

const MINUTE = 60_000;
const CALLBACK_URL = "https://api.example.test/payment/callback";
const ownerId = String(h.owner.id);
const amount = money(1_000_000);
const redirect = { method: "GET", url: "https://mock.test/pay" };
const retryable = { status: "retryable", failureCode: "GATEWAY_TIMEOUT" };

/** What the provider answers about an attempt: nobody has paid, unless a test says otherwise. */
const answers = new Map();
/** What the provider answers to a delivery, in order. */
const deliveries = [];
const { parseCallback, redact } = mockAdapter();

function adapterOf(descriptor) {
  const answer = async ({ attempt }) => answers.get(attempt.id) ?? { status: "pending" };

  return defineAdapter(descriptor, {
    request: async ({ attempt }) => ({
      authority: `mock-${attempt.id}`,
      redirect,
      ...(descriptor === deliverType ? { providerRef: { requiresDelivery: true } } : {}),
    }),
    verify: answer,
    inquiry: answer,
    parseCallback: async (request) => ({ ...(await parseCallback(request)), providerRef: { fromCallback: "1" } }),
    redact,
    ...(descriptor === deliverType ? { deliver: async () => deliveries.shift() } : {}),
  });
}

/** The payment server of this version on the CMS that `cms` stands for. */
function serverOn(cms) {
  return createPaymentServer({
    cms,
    sealPrivateKeys: [h.keys.privateKey],
    callbackUrl: CALLBACK_URL,
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [adapterOf(mockDescriptor), adapterOf(deliverType)],
    logger: createTestLogger({ level: "debug" }).logger,
  });
}

/** Runs one pass of a worker of this version. */
const workOnce = async (server) => {
  const worker = server.worker({ intervalMs: 3_600_000 });

  await worker.tick();
  await worker.stop();
};

const currentCms = createServiceClient(h.payload, h.serviceToken);
const oldApi = oldClient(h.payload, h.serviceToken).payment;
/** What an old CMS would have been sent by the new API. */
const calls = [];
const newApi = serverOn(throughOldContract(currentCms, calls));

const inputsOf = (name, attemptId) => calls.filter((call) => call.name === name && call.input.attemptId === attemptId).map(({ input }) => input);

let seq = 0;

/** What a start needs: an invoice of its own and a method, or the ones of `previous`. */
async function startInput({ type = "mock", previous } = {}) {
  seq += 1;
  if (previous) return { ...previous, idempotencyKey: `m-${seq}` };

  const method = await h.payload.create({
    collection: "payment-methods",
    data: { type, title: type, isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "merchant-mixed" } },
  });
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: `m-${seq}` }, owner: h.owner.id, amount });

  return { ownerId, invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: `m-${seq}`, expectedPayable: amount };
}

/** Starts an attempt as the old API does: the attempt is `redirected`. */
async function startOnOldApi(options) {
  const input = await startInput(options);
  const { attemptId } = await oldApi.startAttempt(input);
  const authority = `mock-${attemptId}`;

  await oldApi.attachAuthority({ attemptId, authority, redirect });

  return { attemptId, authority, input, invoiceId: input.invoiceId };
}

/** Starts an attempt on `server`: the attempt is `redirected`. */
async function startOn(server, options) {
  const input = await startInput(options);
  const started = await server.start(input);

  assert.equal(started.kind, "redirect");

  return { attemptId: started.attemptId, authority: `mock-${started.attemptId}`, input, invoiceId: input.invoiceId };
}

/** The customer comes back to `server`. Returns the query of the result page. */
async function comeBack(server, { attemptId, authority }) {
  const response = await server.handleCallback(attemptId, new Request(`${CALLBACK_URL}/${attemptId}?${new URLSearchParams({ status: "success", authority })}`));
  const { attemptId: _, ...result } = Object.fromEntries(new URL(response.headers.get("Location")).searchParams);

  return result;
}

const countEvents = (invoiceId, name) => h.count("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });

async function assertRecordedOnce({ attemptId, invoiceId }, event = "onInvoicePaid") {
  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal(await h.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { outcome: { equals: "succeeded" } }] }), 1);

  const events = await h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: event } }] });

  assert.equal(events.filter(({ payload }) => String(payload.attemptId) === attemptId).length, 1);
}

/** Makes the next question about an attempt due. */
const makeDue = (attemptId) => h.setColumns("payment-attempts", attemptId, { nextReconcileAt: new Date(Date.now() - 1_000).toISOString() });
const listedByOldApi = async (attemptId) => (await oldApi.listStuckAttempts({ limit: 100 })).attempts.find((attempt) => attempt.attemptId === attemptId);

test("old API, new CMS: a payment from the start to the callback", async () => {
  const attempt = await startOnOldApi();
  const { attemptId, authority, input, invoiceId } = attempt;

  assert.deepEqual((await oldApi.startAttempt(input)).redirect, redirect);
  assert.deepEqual(Object.keys(await oldApi.beginVerify({ attemptId, peek: true })).sort(), ["authority", "methodType", "mode", "payable", "sealedCredentials", "state"]);
  assert.equal((await h.getAttempt(attemptId)).status, "redirected");
  assert.equal((await oldApi.beginVerify({ attemptId })).authority, authority);

  const expected = { attemptStatus: "paid", invoiceStatus: "paid", invoiceId };

  assert.deepEqual(await oldApi.recordVerification({ attemptId, result: paid() }), expected);
  assert.deepEqual(await oldApi.recordVerification({ attemptId, result: { ...paid(), status: "already-verified" } }), expected);
  assert.deepEqual(await oldApi.beginVerify({ attemptId }), { state: "final", status: "paid", invoiceId });
  await assertRecordedOnce(attempt);
});

test("old API, new CMS: a payment that is too late for its invoice is recorded, and the old API reads the answer", async () => {
  const first = await startOnOldApi();
  const second = await startOnOldApi({ previous: first.input });

  for (const { attemptId } of [first, second]) {
    assert.deepEqual(await oldApi.recordVerification({ attemptId, result: paid() }), { attemptStatus: "paid", invoiceStatus: "paid", invoiceId: first.invoiceId });
  }

  await assertRecordedOnce(first);
  await assertRecordedOnce(second, "onInvoicePaidLate");
});

test("old API, new CMS: a start that failed beside another one leaves the payment of the other one open", async () => {
  const attempt = await startOnOldApi();

  // The old API reported a failure here and ended the attempt that the other request had just redirected.
  await assert.rejects(oldApi.failAttempt({ attemptId: attempt.attemptId, code: "GATEWAY_TIMEOUT" }), operationCode("INVALID_TRANSITION"));
  await oldApi.recordVerification({ attemptId: attempt.attemptId, result: paid() });
  await assertRecordedOnce(attempt);
});

test("old worker, new CMS: an attempt without an answer gets a new time and is paid later", async () => {
  const attempt = await startOnOldApi();
  const { attemptId } = attempt;

  await h.age(attemptId, 5 * MINUTE);
  assert.equal((await listedByOldApi(attemptId)).status, "redirected");
  // The old worker moves an attempt before it asks.
  await oldApi.beginVerify({ attemptId });
  await oldApi.recordVerification({ attemptId, result: retryable });

  const { status, nextReconcileAt } = await h.getAttempt(attemptId);

  assert.equal(status, "verifying");
  assert.ok(Date.parse(nextReconcileAt) > Date.now());
  assert.equal(await listedByOldApi(attemptId), undefined);

  // Long after its window: nobody told CMS that the customer is gone, so it stays open.
  await h.age(attemptId, 600 * MINUTE);
  assert.equal((await listedByOldApi(attemptId)).pastVerifyDeadline, true);
  await oldApi.recordVerification({ attemptId, result: { status: "pending" } });
  assert.equal((await h.getAttempt(attemptId)).status, "verifying");

  await makeDue(attemptId);
  assert.ok(await listedByOldApi(attemptId));
  await oldApi.recordVerification({ attemptId, result: paid() });
  await assertRecordedOnce(attempt);
});

test("old worker, new CMS: an ended attempt whose customer came back is listed and can be paid", async () => {
  const attempt = await startOnOldApi();
  const { attemptId } = attempt;

  await oldApi.recordVerification({ attemptId, result: { status: "cancelled" } });
  // The callback began to verify, and its answer was lost.
  await oldApi.beginVerify({ attemptId });
  await makeDue(attemptId);

  assert.equal((await listedByOldApi(attemptId)).status, "cancelled");
  await oldApi.recordVerification({ attemptId, result: paid() });
  await assertRecordedOnce(attempt);
});

/** A paid invoice with a `deliver` task that is queued. */
async function deliverTask(server) {
  const attempt = await startOn(server, { type: "mock-deliver" });

  answers.set(attempt.attemptId, paid());
  assert.equal((await comeBack(server, attempt)).status, "paid");
  await markDelivered(await h.req(), attempt.invoiceId, { deliveredAt: new Date(), invoiceNumber: "INV-1", products: ["Book"] });

  const [{ id }] = await h.find("payment-tasks", { attempt: { equals: attempt.attemptId } });

  return { ...attempt, taskId: String(id), load: async () => (await h.find("payment-tasks", { id: { equals: id } }))[0] };
}

test("old worker, new CMS: a task that the provider accepted is polled and never fails by its count", async () => {
  const { taskId, load, invoiceId } = await deliverTask(serverOn(currentCms));
  const claim = async () => (await oldApi.claimTasks({ limit: 50, leaseMs: 120_000 })).tasks.find((task) => task.taskId === taskId);

  for (let poll = 1; poll <= 7; poll += 1) {
    const { claimedAt } = await claim();

    assert.deepEqual(await oldApi.reportTask({ taskId, claimedAt, outcome: "retry", error: "PENDING", result: { refNumber: "R-1" } }), { status: "queued" });
    assert.equal((await load()).polls, poll);
    await h.setColumns("payment-tasks", taskId, { runAfter: new Date(Date.now() - 1_000).toISOString() });
  }

  const { claimedAt } = await claim();

  await oldApi.reportTask({ taskId, claimedAt, outcome: "succeeded" });
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "delivered");
});

test("a discount needs both sides first: the old API cannot read a list that holds one", async () => {
  const { ownerId: owner, invoiceId } = await startInput();
  const list = () => oldApi.listMethods({ invoiceId, ownerId: owner });

  assert.ok((await list()).methods.length > 0);

  const discount = await h.payload.create({
    collection: "payment-methods",
    data: { type: "mock", title: "Discount", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m-1" }, adjustmentPercent: -5 },
  });

  await assert.rejects(list());
  assert.ok((await serverOn(currentCms).listMethods({ invoiceId, ownerId: owner })).methods.some((method) => method.adjustment.amount.amount === -50_000));

  await h.payload.update({ collection: "payment-methods", id: discount.id, data: { isEnabled: false } });
  assert.ok((await list()).methods.length > 0);
});

test("new API, old CMS: a payment from the start to the callback", async () => {
  const attempt = await startOn(newApi);
  const { attemptId } = attempt;

  answers.set(attemptId, paid());
  assert.deepEqual(await comeBack(newApi, attempt), { status: "paid" });
  assert.deepEqual(await comeBack(newApi, attempt), { status: "paid" });
  // What the old CMS knows nothing of never reached it, and nothing failed.
  assert.deepEqual(inputsOf("recordVerification", attemptId).map((input) => Object.keys(input).sort()), [["attemptId", "result"]]);
  await assertRecordedOnce(attempt);
});

test("new API, old CMS: a late payment is `paid` in the result, without `late`", async () => {
  const first = await startOn(newApi);
  const second = await startOn(newApi, { previous: first.input });

  for (const attempt of [first, second]) {
    answers.set(attempt.attemptId, paid());
    assert.deepEqual(await comeBack(newApi, attempt), { status: "paid" });
  }
  await assertRecordedOnce(first);
  await assertRecordedOnce(second, "onInvoicePaidLate");
});

test("new worker, old CMS: an abandoned attempt stays open, and a payment after that is recorded", async () => {
  const attempt = await startOn(newApi);
  const { attemptId } = attempt;

  await h.age(attemptId, 26 * MINUTE);
  await workOnce(newApi);
  assert.deepEqual(inputsOf("recordVerification", attemptId), [{ attemptId, result: { status: "retryable", failureCode: "PENDING" } }]);
  assert.equal((await h.getAttempt(attemptId)).status, "redirected");

  answers.set(attemptId, paid());
  await makeDue(attemptId);
  await workOnce(newApi);
  await assertRecordedOnce(attempt);
});

test("both sides new: the same abandoned attempt ends, and a payment after that is still recorded", async () => {
  const server = serverOn(currentCms);
  const attempt = await startOn(server);

  await h.age(attempt.attemptId, 26 * MINUTE);
  await workOnce(server);
  assert.equal((await h.getAttempt(attempt.attemptId)).status, "expired");

  answers.set(attempt.attemptId, paid());
  assert.deepEqual(await comeBack(server, attempt), { status: "paid" });
  await assertRecordedOnce(attempt);
});

test("new worker, old CMS: a task that the provider accepted is reported as a retry", async () => {
  const { taskId, load, invoiceId } = await deliverTask(newApi);

  deliveries.push({ status: "pending", refNumber: "R-1" }, { status: "succeeded" });
  await workOnce(newApi);

  const [report] = calls.filter((call) => call.name === "reportTask" && call.input.taskId === taskId).map(({ input }) => input);

  assert.deepEqual([report.outcome, report.error, report.result], ["retry", "PENDING", { refNumber: "R-1" }]);
  assert.equal((await load()).status, "queued");

  await h.setColumns("payment-tasks", taskId, { runAfter: new Date(Date.now() - 1_000).toISOString() });
  await workOnce(newApi);
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "delivered");
  assert.equal(await countEvents(invoiceId, "onInvoiceDelivered"), 1);
});

test("an old API and a new worker on one attempt record its payment once", async () => {
  const attempt = await startOnOldApi();
  const { attemptId } = attempt;

  answers.set(attemptId, { ...paid(), status: "already-verified" });
  await h.age(attemptId, 5 * MINUTE);
  // The old API has verified and lost its report; then the new worker asks, and the old API sends the report again.
  await oldApi.beginVerify({ attemptId });
  await makeDue(attemptId);
  await workOnce(serverOn(currentCms));
  assert.equal((await oldApi.recordVerification({ attemptId, result: paid() })).attemptStatus, "paid");
  await assertRecordedOnce(attempt);
});
