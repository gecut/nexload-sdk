import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq } from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { createSealer } from "@nexload-sdk/seal";

import { defineAdapter, defineAdapterDescriptor, isPaymentError, mockDescriptor, PAYMENT_SEAL_PURPOSE } from "../../dist/index.js";
import { createInvoice } from "../../dist/payload/index.js";
import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

import { createPaymentTestPayload, createServiceClient } from "./fixture.mjs";

const CALLBACK_URL = "https://api.example.test/payment/callback";
const MERCHANT = "merchant-secret-7731";
const RESULT_URL = "https://shop.example.test/payment/result";

/** A BNPL-like type whose eligibility check never answers, to prove the list does not wait for it. */
const slowDescriptor = defineAdapterDescriptor({
  ...mockDescriptor,
  type: "mock-slow",
  capabilities: { eligibility: true },
});
/** A type whose eligibility check answers `eligible: true`. */
const eligibleDescriptor = defineAdapterDescriptor({
  ...mockDescriptor,
  type: "mock-eligible",
  capabilities: { eligibility: true },
});
/** A type whose provider request never answers, to prove start gives up and fails the attempt. */
const hangingDescriptor = defineAdapterDescriptor({ ...mockDescriptor, type: "mock-hang", capabilities: {} });

/** A type whose adapter calls throw an error quoting a secret, when `boom` says so. */
const boomDescriptor = defineAdapterDescriptor({ ...mockDescriptor, type: "mock-boom", capabilities: { eligibility: true } });
const boom = { request: false, verify: false, parse: false };

const never = () => new Promise(() => {});
const base = mockAdapter();
const baseImpl = { request: base.request, verify: base.verify, parseCallback: base.parseCallback, redact: base.redact };
const slowAdapter = defineAdapter(slowDescriptor, { ...baseImpl, eligibility: never });
const eligibleAdapter = defineAdapter(eligibleDescriptor, { ...baseImpl, eligibility: async () => ({ eligible: true }) });
const hangingAdapter = defineAdapter(hangingDescriptor, { ...baseImpl, request: never });
const leak = () => Object.assign(new Error(`provider said: bad merchant ${MERCHANT}`), { code: "E_PROVIDER", body: { merchant: MERCHANT } });
const boomAdapter = defineAdapter(boomDescriptor, {
  ...baseImpl,
  request: (ctx) => (boom.request ? Promise.reject(leak()) : base.request(ctx)),
  verify: (ctx) => (boom.verify ? Promise.reject(leak()) : base.verify(ctx)),
  parseCallback: (request) => (boom.parse ? Promise.reject(leak()) : base.parseCallback(request)),
  eligibility: () => Promise.reject(leak()),
});

const dir = await mkdtemp(path.join(tmpdir(), "payment-server-"));
const env = await createPaymentTestPayload({ dir, methodTypes: [mockDescriptor, slowDescriptor, eligibleDescriptor, hangingDescriptor, boomDescriptor] });
const { payload, owner, keys, serviceToken, destroy } = env;
const log = createTestLogger({ level: "debug" });
const scenarios = {};
const server = createPaymentServer({
  cms: createServiceClient(payload, serviceToken),
  sealPrivateKeys: [keys.privateKey],
  callbackUrl: CALLBACK_URL,
  resultUrl: RESULT_URL,
  adapters: [mockAdapter({ scenarios }), slowAdapter, eligibleAdapter, hangingAdapter, boomAdapter],
  logger: log.logger,
  eligibilityTimeoutMs: 200,
  adapterTimeoutMs: 200,
});

test.after(async () => {
  await destroy();
  await rm(dir, { recursive: true, force: true });
});

const money = (amount, unit = "IRR") => ({ amount, unit });
const ownerId = String(owner.id);
const getAttempt = (id) => payload.findByID({ collection: "payment-attempts", id, depth: 0 });
const countVerifications = (attemptId) => payload.count({ collection: "payment-verifications", where: { attempt: { equals: attemptId } } }).then((r) => r.totalDocs);
const paymentCode = (code) => (error) => {
  assert.equal(isPaymentError(error), true, `expected PaymentError ${code}, got ${error?.name} ${error?.code}`);
  assert.equal(error.code, code);

  return true;
};

let seq = 0;

const newInvoice = async (input = {}) =>
  createInvoice(await createLocalReq({}, payload), {
    ref: { type: "order", id: `o-${(seq += 1)}` },
    owner: owner.id,
    amount: money(1_000_000),
    ...input,
  });

const createMethod = (data = {}) =>
  payload.create({
    collection: "payment-methods",
    data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: MERCHANT }, ...data },
  });

const start = (invoiceId, methodId, input = {}) =>
  server.start({ invoiceId, methodId: String(methodId), ownerId, idempotencyKey: `k-${(seq += 1)}`, expectedPayable: money(1_000_000), ...input });

const callback = (attemptId, query) => server.handleCallback(attemptId, new Request(`${CALLBACK_URL}/${attemptId}?${new URLSearchParams(query)}`));

function assertResult(response, attemptId, status) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Cache-Control"), "no-store");

  const location = new URL(response.headers.get("Location"));

  assert.equal(`${location.origin}${location.pathname}`, RESULT_URL);
  assert.equal(location.searchParams.get("attemptId"), attemptId);
  assert.equal(location.searchParams.get("status"), status);
}

/** Starts a gateway attempt on a fresh invoice: the attempt is `redirected`. */
async function redirected(methodData) {
  const method = await createMethod(methodData);
  const invoice = await newInvoice();
  const result = await start(invoice.id, method.id);

  return { ...result, invoiceId: invoice.id, methodId: String(method.id) };
}

test("start returns the provider GET redirect and moves the attempt to redirected", async () => {
  const result = await redirected();

  assert.equal(result.kind, "redirect");
  assert.deepEqual(result.redirect, { method: "GET", url: `https://mock.invalid/pay/mock-${result.attemptId}` });

  const attempt = await getAttempt(result.attemptId);

  assert.equal(attempt.status, "redirected");
  assert.equal(attempt.authority, `mock-${result.attemptId}`);
});

test("start with the same idempotency key returns the stored redirect", async () => {
  const method = await createMethod();
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey: "same-key", expectedPayable: money(1_000_000) };
  const first = await server.start(input);
  const second = await server.start(input);

  assert.equal(second.attemptId, first.attemptId);
  assert.deepEqual(second.redirect, first.redirect);
});

/** Records that the provider refused the payment: the attempt is `failed`. */
const recordFailed = (attemptId) =>
  createServiceClient(payload, serviceToken).payment.recordVerification({ attemptId, result: { status: "failed", failureCode: "GATEWAY_ERROR" } });

/** Starts a gateway attempt with a known idempotency key, so a test can repeat the start. */
async function startWithKey(idempotencyKey) {
  const method = await createMethod();
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey, expectedPayable: money(1_000_000) };

  return { input, first: await server.start(input) };
}

test("a repeated start of a failed attempt returns no stale redirect", async () => {
  const { input, first } = await startWithKey("replay-failed");

  await recordFailed(first.attemptId);
  await assert.rejects(server.start(input), (error) => {
    paymentCode("INVALID_TRANSITION")(error);
    assert.equal(error.details.status, "failed");

    return true;
  });
});

test("a repeated start keeps its redirect while the worker asks about the attempt", async () => {
  const { input, first } = await startWithKey("replay-listed");
  const cms = createServiceClient(payload, serviceToken).payment;
  const longAgo = new Date(Date.now() - 3_600_000).toISOString();

  await setAttemptColumns(first.attemptId, { updatedAt: longAgo });

  const { attempts } = await cms.listStuckAttempts({ limit: 100 });

  assert.ok(attempts.some((attempt) => attempt.attemptId === first.attemptId));
  assert.deepEqual(await server.start(input), first);
  await cms.recordVerification({ attemptId: first.attemptId, result: { status: "retryable" } });
  assert.deepEqual(await server.start(input), first);
});

test("a repeated start of a paid attempt returns no stale redirect", async () => {
  const { input, first } = await startWithKey("replay-paid");

  assertResult(await callback(first.attemptId, { status: "success", authority: `mock-${first.attemptId}` }), first.attemptId, "paid");
  await assert.rejects(server.start(input), (error) => {
    paymentCode("INVALID_TRANSITION")(error);
    assert.equal(error.details.status, "paid");

    return true;
  });
});

test("a CMS failure while recording a provider success answers pending and leaves the attempt verifying", async () => {
  const client = createServiceClient(payload, serviceToken);
  const failing = new Proxy(client.payment, {
    get: (target, name) =>
      name === "recordVerification"
        ? async () => {
            throw new Error("CMS unreachable");
          }
        : target[name],
  });
  const flaky = createPaymentServer({
    cms: { payment: failing },
    sealPrivateKeys: [keys.privateKey],
    callbackUrl: CALLBACK_URL,
    resultUrl: RESULT_URL,
    adapters: [mockAdapter()],
    logger: log.logger,
  });
  const { attemptId } = await redirected();
  const response = await flaky.handleCallback(attemptId, new Request(`${CALLBACK_URL}/${attemptId}?status=success&authority=mock-${attemptId}`));

  assertResult(response, attemptId, "pending");
  assert.equal((await getAttempt(attemptId)).status, "verifying");
  assert.equal(await countVerifications(attemptId), 0);
});

test("a start that failed while CMS is down gives the reason of the provider, and the key goes on later", async () => {
  const { payment } = createServiceClient(payload, serviceToken);
  const isDown = async () => {
    throw new Error("CMS unreachable");
  };
  const down = createPaymentServer({
    cms: { payment: { ...payment, failAttempt: isDown } },
    sealPrivateKeys: [keys.privateKey],
    callbackUrl: CALLBACK_URL,
    resultUrl: RESULT_URL,
    adapters: [boomAdapter],
    logger: log.logger,
  });
  const method = await createMethod({ type: "mock-boom" });
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey: "down-1", expectedPayable: money(1_000_000) };

  boom.request = true;
  try {
    await assert.rejects(down.start(input), paymentCode("GATEWAY_ERROR"));
  } finally {
    boom.request = false;
  }

  const unrecorded = log.entries.filter((entry) => entry.event === "payment.attempt.fail_unrecorded");

  assert.deepEqual(unrecorded.map(({ level, code }) => [level, code]), [["error", "GATEWAY_ERROR"]]);
  // No redirect left, so the attempt is still `created` and the same key can go on.
  assert.equal((await getAttempt(unrecorded[0].attemptId)).status, "created");
  assert.deepEqual([(await server.start(input)).kind, (await getAttempt(unrecorded[0].attemptId)).status], ["redirect", "redirected"]);
});

test("callback after start redirects 303 with status=paid and no-store", async () => {
  const { attemptId } = await redirected();
  const response = await callback(attemptId, { status: "success", authority: `mock-${attemptId}` });

  assertResult(response, attemptId, "paid");
  assert.equal((await getAttempt(attemptId)).status, "paid");
});

test("a second callback reports paid and leaves one verification row", async () => {
  const { attemptId } = await redirected();

  assertResult(await callback(attemptId, { status: "success", authority: `mock-${attemptId}` }), attemptId, "paid");
  assertResult(await callback(attemptId, { status: "success", authority: `mock-${attemptId}` }), attemptId, "paid");
  assert.equal(await countVerifications(attemptId), 1);
});

test("a forged authority redirects status=error and changes nothing", async () => {
  const { attemptId } = await redirected();
  const before = log.entries.length;
  const response = await callback(attemptId, { status: "success", authority: "mock-someone-else" });

  assertResult(response, attemptId, "error");
  assert.equal((await getAttempt(attemptId)).status, "redirected");
  assert.equal(await countVerifications(attemptId), 0);

  const mismatch = log.entries.slice(before).find((entry) => entry.event === "payment.callback.authority_mismatched");

  assert.ok(mismatch, "authority mismatch is logged");
  assert.equal(mismatch.level, "error");
  assert.equal(JSON.stringify(mismatch).includes("mock-someone-else"), false, "the forged authority is not logged");
});

test("live mode refuses test credentials and fails the attempt", async () => {
  const method = await createMethod({ mode: "live", credentialsInput: { merchant: "test" } });
  const invoice = await newInvoice();

  await assert.rejects(start(invoice.id, method.id), paymentCode("TEST_CREDENTIALS_IN_LIVE"));

  const [attempt] = (await payload.find({ collection: "payment-attempts", where: { invoice: { equals: invoice.id } }, depth: 0 })).docs;

  assert.equal(attempt.status, "failed");
  assert.equal(attempt.failureCode, "TEST_CREDENTIALS_IN_LIVE");
});

/** Stores `token` as the method's sealed credentials, as CMS would, and starts a payment on it. */
async function startWithStored(token) {
  const method = await createMethod();
  const invoice = await newInvoice();

  await payload.db.updateOne({ collection: "payment-methods", where: { id: { equals: method.id } }, data: { sealedCredentials: token }, returning: false });

  return { invoice, attempt: start(invoice.id, method.id) };
}

test("credentials sealed to an unknown key fail the attempt with SEAL_KEY_UNKNOWN", async () => {
  const other = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const token = await createSealer({ publicKey: other.publicKey, purpose: PAYMENT_SEAL_PURPOSE }).seal({ merchant: MERCHANT });
  const { invoice, attempt } = await startWithStored(token);

  await assert.rejects(attempt, paymentCode("SEAL_KEY_UNKNOWN"));

  const [stored] = (await payload.find({ collection: "payment-attempts", where: { invoice: { equals: invoice.id } }, depth: 0 })).docs;

  assert.equal(stored.status, "failed");
  assert.equal(stored.failureCode, "SEAL_KEY_UNKNOWN");
});

test("credentials sealed for another purpose fail the attempt with SEAL_INVALID, without the seal error as cause", async () => {
  const token = await createSealer({ publicKey: keys.publicKey, purpose: "nexload:other" }).seal({ merchant: MERCHANT });
  const { attempt } = await startWithStored(token);
  const error = await attempt.catch((caught) => caught);

  assert.equal(paymentCode("SEAL_INVALID")(error), true);
  assert.equal(error.cause, undefined);
});

test("a provider request that never answers fails the attempt with GATEWAY_TIMEOUT", async () => {
  const method = await createMethod({ type: "mock-hang", title: "Hang" });
  const invoice = await newInvoice();

  await assert.rejects(start(invoice.id, method.id), paymentCode("GATEWAY_TIMEOUT"));

  const [attempt] = (await payload.find({ collection: "payment-attempts", where: { invoice: { equals: invoice.id } }, depth: 0 })).docs;

  assert.equal(attempt.status, "failed");
  assert.equal(attempt.failureCode, "GATEWAY_TIMEOUT");
});

/** A server on the same CMS with other adapters or another CMS client. */
const serverWith = (adapters, cms = createServiceClient(payload, serviceToken)) =>
  createPaymentServer({
    cms,
    sealPrivateKeys: [keys.privateKey],
    callbackUrl: CALLBACK_URL,
    resultUrl: RESULT_URL,
    adapters,
    logger: log.logger,
    adapterTimeoutMs: 200,
  });

test("a start that failed needs a new key", async () => {
  let requests = 0;
  const flaky = serverWith([
    defineAdapter({ ...mockDescriptor, capabilities: {} }, { ...baseImpl, request: (ctx) => ((requests += 1) === 1 ? never() : base.request(ctx)) }),
  ]);
  const method = await createMethod();
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey: "burnt", expectedPayable: money(1_000_000) };

  await assert.rejects(flaky.start(input), paymentCode("GATEWAY_TIMEOUT"));
  await assert.rejects(flaky.start(input), (error) => {
    paymentCode("INVALID_TRANSITION")(error);
    assert.equal(error.details.status, "failed");

    return true;
  });
  assert.equal(requests, 1, "the repeated start did not reach the provider");
  assert.equal((await flaky.start({ ...input, idempotencyKey: "fresh" })).kind, "redirect");
});

test("the provider request sees the invoice and its reference; verify and inquiry do not", async () => {
  const seen = {};
  const watch = (call, run) => (ctx) => {
    seen[call] = ctx;

    return run(ctx);
  };
  const adapter = defineAdapter(mockDescriptor, {
    ...baseImpl,
    request: watch("request", base.request),
    verify: watch("verify", base.verify),
    inquiry: watch("inquiry", async () => ({ status: "pending" })),
  });
  const watched = serverWith([adapter]);
  const method = await createMethod();
  const invoice = await newInvoice({ ref: { type: "order", id: "o-1" } });
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey: "ref", expectedPayable: money(1_000_000) };
  const { attemptId } = await watched.start(input);

  assert.deepEqual(seen.request.invoice, { id: invoice.id, ref: { type: "order", id: "o-1" } });

  await setAttemptColumns(attemptId, { updatedAt: new Date(Date.now() - 3_600_000).toISOString() });
  await watched.worker({ intervalMs: 3_600_000 }).tick();
  assert.ok(seen.inquiry);
  assert.equal("invoice" in seen.inquiry, false);

  await watched.handleCallback(attemptId, new Request(`${CALLBACK_URL}/${attemptId}?status=success&authority=mock-${attemptId}`));
  assert.ok(seen.verify);
  assert.equal("invoice" in seen.verify, false);

  // A CMS from before `ref` does not send it.
  const cms = createServiceClient(payload, serviceToken);
  const older = {
    payment: {
      ...cms.payment,
      startAttempt: async (...args) => {
        const { ref: _, ...answer } = await cms.payment.startAttempt(...args);

        return answer;
      },
    },
  };
  const other = await newInvoice();

  await serverWith([adapter], older).start({ ...input, invoiceId: other.id });
  assert.deepEqual(seen.request.invoice, { id: other.id });
});

test("a verify timeout redirects status=pending and leaves the attempt verifying", async () => {
  const { attemptId } = await redirected();

  scenarios[attemptId] = "timeout";

  assertResult(await callback(attemptId, { status: "success", authority: `mock-${attemptId}` }), attemptId, "pending");
  assert.equal((await getAttempt(attemptId)).status, "verifying");
  assert.equal(await countVerifications(attemptId), 0);
});

test("a cancelled payment redirects status=cancelled", async () => {
  const { attemptId } = await redirected();

  scenarios[attemptId] = "cancelled";

  assertResult(await callback(attemptId, { status: "cancelled", authority: `mock-${attemptId}` }), attemptId, "cancelled");
  assert.equal((await getAttempt(attemptId)).status, "cancelled");
});

test("a late callback for an attempt that already failed still verifies and settles it", async () => {
  const { attemptId } = await redirected();

  await recordFailed(attemptId);
  assertResult(await callback(attemptId, { status: "success", authority: `mock-${attemptId}` }), attemptId, "paid");
  assert.equal((await getAttempt(attemptId)).status, "paid");
});

test("an unknown attempt redirects status=error", async () => {
  assertResult(await callback("999999", { status: "success" }), "999999", "error");
});

test("card-to-card start returns the card and payable amount", async () => {
  const method = await payload.create({
    collection: "payment-methods",
    data: {
      type: "card-to-card",
      title: "Card",
      isEnabled: true,
      mode: "live",
      cards: [{ number: "6037992222222222", holderName: "Ali", bankName: "Mellat", isEnabled: true }],
    },
  });
  const invoice = await newInvoice();
  const result = await start(invoice.id, method.id);

  assert.equal(result.kind, "card-to-card");
  assert.deepEqual(result.card, { number: "6037992222222222", holderName: "Ali", bankName: "Mellat" });
  assert.deepEqual(result.payable, money(1_000_000));

  const submitted = await server.submitCardToCard({
    attemptId: result.attemptId,
    ownerId,
    trackingCode: "T-1",
    payerCardLast4: "1234",
    paidAt: new Date().toISOString(),
  });

  assert.equal(submitted.status, "awaiting-review");
  assert.equal((await server.withdrawCardToCard({ attemptId: result.attemptId, ownerId })).status, "cancelled");
});

test("card-to-card pass-through refuses another owner with NOT_OWNER", async () => {
  const method = await payload.create({
    collection: "payment-methods",
    data: { type: "card-to-card", title: "Card 2", isEnabled: true, mode: "live", cards: [{ number: "6037992222222222", holderName: "Ali", bankName: "Mellat" }] },
  });
  const invoice = await newInvoice();
  const result = await start(invoice.id, method.id);

  await assert.rejects(
    server.submitCardToCard({ attemptId: result.attemptId, ownerId: "someone-else", trackingCode: "T", payerCardLast4: "1234", paidAt: new Date().toISOString() }),
    paymentCode("NOT_OWNER"),
  );
});

const cardMethod = (title) =>
  payload.create({
    collection: "payment-methods",
    data: { type: "card-to-card", title, isEnabled: true, mode: "live", cards: [{ number: "6037993333333333", holderName: "Sara", bankName: "Saman", isEnabled: true }] },
  });
const setAttemptColumns = async (id, values) => {
  const db = payload.db;
  const table = db.tables[db.tableNameMap.get("payment_attempts")];

  await db.drizzle.update(table).set(values).where(db.operators.equals(table.id, id));
};
const claimFor = (attemptId, trackingCode = `T-${attemptId}`) => ({ attemptId, ownerId, trackingCode, payerCardLast4: "1234", paidAt: new Date().toISOString() });

test("a card-to-card attempt older than the attempt TTL survives a worker tick and can still be submitted", async () => {
  const method = await cardMethod("Card TTL");
  const invoice = await newInvoice();
  const key = `c2c-ttl-${(seq += 1)}`;
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey: key, expectedPayable: money(1_000_000) };
  const result = await server.start(input);
  const longAgo = new Date(Date.now() - 7 * 24 * 3_600_000).toISOString();

  await setAttemptColumns(result.attemptId, { expiresAt: longAgo, createdAt: longAgo, updatedAt: longAgo });

  const worker = server.worker({ intervalMs: 3_600_000 });

  await worker.tick();
  await worker.stop();
  assert.equal((await getAttempt(result.attemptId)).status, "created");

  // The customer may come back to the card details while transferring.
  const replayed = await server.start(input);

  assert.equal(replayed.kind, "card-to-card");
  assert.equal(replayed.card.number, "6037993333333333");
  assert.equal((await server.submitCardToCard(claimFor(result.attemptId))).status, "awaiting-review");
});

test("a repeated card-to-card start sends card details only while the attempt is created", async () => {
  const method = await cardMethod("Card replay");
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey: `c2c-replay-${(seq += 1)}`, expectedPayable: money(1_000_000) };
  const cms = createServiceClient(payload, serviceToken);
  const { attemptId } = await server.start(input);

  await server.submitCardToCard(claimFor(attemptId));

  const pending = await server.start(input);

  assert.deepEqual(pending, { kind: "awaiting-review", attemptId, payable: money(1_000_000) });
  assert.equal((await cms.payment.startAttempt(input)).card, undefined, "CMS sends no card for an attempt past created");

  await server.withdrawCardToCard({ attemptId, ownerId });

  const cancelled = await server.start(input).catch((error) => error);

  assert.equal(isPaymentError(cancelled), true);
  assert.equal(cancelled.code, "INVALID_TRANSITION");
  assert.equal(cancelled.details.status, "cancelled");
  assert.equal(JSON.stringify(cancelled).includes("6037993333333333"), false);
  assert.equal((await cms.payment.startAttempt(input)).card, undefined);
  assert.equal((await getAttempt(attemptId)).status, "cancelled", "a replay changes nothing");
});

test("start does not send the customer to CMS, which ignores it", async () => {
  const real = createServiceClient(payload, serviceToken);
  const sent = [];
  const watched = {
    payment: {
      ...real.payment,
      startAttempt: (input, ...rest) => {
        sent.push(input);

        return real.payment.startAttempt(input, ...rest);
      },
    },
  };
  const watchedServer = createPaymentServer({
    cms: watched,
    sealPrivateKeys: [keys.privateKey],
    callbackUrl: CALLBACK_URL,
    resultUrl: RESULT_URL,
    adapters: [mockAdapter({ scenarios })],
    logger: log.logger,
  });
  const method = await createMethod();
  const invoice = await newInvoice();
  const result = await watchedServer.start({
    invoiceId: invoice.id,
    methodId: String(method.id),
    ownerId,
    idempotencyKey: `cust-${(seq += 1)}`,
    expectedPayable: money(1_000_000),
    customer: { mobile: "09120000000" },
  });

  assert.equal(result.kind, "redirect");
  assert.equal(sent.length, 1);
  assert.equal("customer" in sent[0], false);
});

test("listMethods marks a timed-out eligibility check unavailable and strips credentials", async () => {
  await payload.delete({ collection: "payment-methods", where: { id: { exists: true } } });
  await createMethod({ title: "A mock" });
  await createMethod({ type: "mock-slow", title: "B slow" });
  await createMethod({ type: "mock-eligible", title: "C eligible" });

  const invoice = await newInvoice();
  const listed = await server.listMethods({ invoiceId: invoice.id, ownerId, customer: { mobile: "09120000000" } });
  const byTitle = Object.fromEntries(listed.methods.map((m) => [m.title, m]));

  assert.equal(byTitle["A mock"].available, true);
  assert.equal(byTitle["B slow"].available, false);
  assert.equal(byTitle["C eligible"].available, true);
  for (const method of listed.methods) assert.equal("sealedCredentials" in method, false);
  assert.equal(listed.invoice.id, invoice.id);
});

test("a method whose type has no adapter here is listed as unavailable", async () => {
  await payload.delete({ collection: "payment-methods", where: { id: { exists: true } } });
  await createMethod({ title: "A mock" });
  await createMethod({ title: "B mock" });
  await createMethod({ type: "mock-eligible", title: "C eligible" });
  await createMethod({ type: "mock-hang", title: "D hang" });
  await cardMethod("E card");

  const invoice = await newInvoice();
  const before = log.entries.length;
  const listed = await serverWith([hangingAdapter]).listMethods({ invoiceId: invoice.id, ownerId });

  assert.deepEqual(
    listed.methods.map((m) => [m.title, m.available]),
    [["A mock", false], ["B mock", false], ["C eligible", false], ["D hang", true], ["E card", true]],
  );

  const warnings = log.entries.slice(before).filter((entry) => entry.level === "warn");

  assert.deepEqual(warnings.map((entry) => entry.event), ["payment.method.adapter_missing"]);
  assert.deepEqual(warnings[0].providers, ["mock", "mock-eligible"]);
});

test("listMethods refuses another owner with NOT_OWNER", async () => {
  const invoice = await newInvoice();

  await assert.rejects(server.listMethods({ invoiceId: invoice.id, ownerId: "someone-else" }), paymentCode("NOT_OWNER"));
});

test("adapter errors are logged as name and code only, never their message or payload", async () => {
  const before = log.entries.length;
  const method = await createMethod({ type: "mock-boom", title: "Boom" });

  // Eligibility check.
  const invoice = await newInvoice();

  await server.listMethods({ invoiceId: invoice.id, ownerId });

  // Provider request.
  boom.request = true;
  await assert.rejects(start(invoice.id, method.id), paymentCode("GATEWAY_ERROR"));
  boom.request = false;

  // Provider verify on callback.
  const other = await newInvoice();
  const { attemptId } = await start(other.id, method.id);

  boom.verify = true;
  assertResult(await callback(attemptId, { status: "success", authority: `mock-${attemptId}` }), attemptId, "pending");
  boom.verify = false;

  const entries = log.entries.slice(before);
  const events = ["payment.eligibility.check_failed", "payment.provider.request_failed", "payment.provider.verify_failed"];

  for (const event of events) {
    const entry = entries.find((candidate) => candidate.event === event);

    assert.ok(entry, `${event} is logged`);
    assert.equal("err" in entry, false, `${event} carries no raw error`);
    assert.deepEqual(entry.error, { name: "Error", code: "E_PROVIDER" }, event);
  }
  assert.equal(JSON.stringify(entries).includes(MERCHANT), false);
});

test("parseCallback throw is logged without the raw error", async () => {
  const method = await createMethod({ type: "mock-boom", title: "Boom parse" });
  const invoice = await newInvoice();
  const { attemptId } = await start(invoice.id, method.id);
  const before = log.entries.length;

  boom.parse = true;

  const response = await callback(attemptId, { status: "success", authority: `mock-${attemptId}` });

  boom.parse = false;

  assertResult(response, attemptId, "error");
  assert.equal((await getAttempt(attemptId)).status, "redirected");

  const entries = log.entries.slice(before);
  const parseFailed = entries.find((entry) => entry.event === "payment.callback.parse_failed");

  assert.ok(parseFailed, "the parse failure is logged");
  assert.deepEqual(parseFailed.error, { name: "Error", code: "E_PROVIDER" });
  assert.equal(entries.some((entry) => "err" in entry), false, "no entry carries the raw error");
  assert.equal(JSON.stringify(entries).includes(MERCHANT), false);
});

test("no log entry carries credentials", () => {
  const all = JSON.stringify(log.entries);

  assert.equal(all.includes(MERCHANT), false);
  assert.equal(all.includes('"merchant"'), false);
});
