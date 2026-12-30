import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

import { createInvoice } from "../../dist/payload/index.js";

import { createServiceClient } from "./fixture.mjs";
import { money, setup } from "./verify-helpers.mjs";

// Kill-point suite (spec 12): one failure per service boundary, then the end state after a worker tick.
// Own process: a second Payload instance in one process does not get its schema pushed.
// `transactions: false` lets the parallel-callback test interleave on SQLite instead of failing with SQLITE_BUSY.
// Postgres ignores it and runs with transactions, as in production.
const CALLBACK_URL = "https://api.example.test/payment/callback";
const RESULT_URL = "https://shop.example.test/payment/result";
const credentialsInput = { merchant: "merchant-secret-9904" };

let hostFails = false;
const hostCalls = [];
const h = await setup({
  transactions: false,
  events: {
    onInvoicePaid: (event) => {
      hostCalls.push(event);
      if (hostFails) throw new Error("host handler exploded");
    },
  },
});

test.after(() => h.destroy());

const scenarios = {};
// One adapter instance across servers: the provider's own "already verified" memory survives an API crash.
const mock = mockAdapter({ scenarios });
const log = createTestLogger({ level: "debug" });
const ownerId = String(h.owner.id);
const healthyClient = createServiceClient(h.payload, h.serviceToken);

/** A server whose CMS client throws on the named operations: the API dying at that boundary. */
function newServer(failOn = []) {
  const payment = new Proxy(healthyClient.payment, {
    get: (target, name) =>
      failOn.includes(name)
        ? async () => {
            throw new Error(`CMS unreachable: ${String(name)}`);
          }
        : target[name],
  });

  return createPaymentServer({
    cms: { payment },
    sealPrivateKeys: [h.keys.privateKey],
    callbackUrl: CALLBACK_URL,
    resultUrl: RESULT_URL,
    adapters: [mock],
    logger: log.logger,
    adapterTimeoutMs: 200,
  });
}

const server = newServer();
// A long interval: tests drive passes with `tick()`.
const worker = server.worker({ intervalMs: 3_600_000 });

test.after(() => worker.stop());

const ago = (ms) => new Date(Date.now() - ms).toISOString();
let seq = 0;

/** Starts a gateway attempt through `through` (a payment server); returns the ids. */
async function startAttempt(through = server, amount = money(1_000_000)) {
  seq += 1;

  const method = await h.payload.create({
    collection: "payment-methods",
    data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", credentialsInput },
  });
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: `e2e-${seq}` }, owner: h.owner.id, amount });
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId, idempotencyKey: `e2e-k-${seq}`, expectedPayable: amount };

  return { input, invoiceId: invoice.id, methodId: String(method.id), run: () => through.start(input) };
}

const callback = (through, attemptId, query) =>
  through.handleCallback(attemptId, new Request(`${CALLBACK_URL}/${attemptId}?${new URLSearchParams(query)}`));
const success = (attemptId) => ({ status: "success", authority: `mock-${attemptId}` });
const resultStatus = (response) => new URL(response.headers.get("Location")).searchParams.get("status");
const verificationsOf = (attemptId) => h.find("payment-verifications", { attempt: { equals: attemptId } });
/** Polls `read` until it returns a value; fails after 5 s. */
async function eventually(read) {
  for (let i = 0; i < 100; i += 1) {
    const value = await read();

    if (value !== undefined) return value;
    await sleep(50);
  }

  throw new Error("condition not reached in 5 s");
}
const paidEvents = (invoiceId) => h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: "onInvoicePaid" } }] });

test("1. API dies after provider request, before attachAuthority: attempt stays created, then expires past TTL", async () => {
  const dying = newServer(["attachAuthority"]);
  const { run, invoiceId } = await startAttempt(dying);

  await assert.rejects(run());

  const [attempt] = await h.find("payment-attempts", { invoice: { equals: invoiceId } });

  assert.equal(attempt.status, "created");
  assert.equal(attempt.authority ?? null, null);

  // Within the TTL the reconciler leaves it alone.
  await worker.tick();
  assert.equal((await h.getAttempt(attempt.id)).status, "created");

  await h.setColumns("payment-attempts", attempt.id, { expiresAt: ago(60_000) });
  await worker.tick();

  assert.equal((await h.getAttempt(attempt.id)).status, "expired");
  assert.equal((await h.getInvoice(invoiceId)).status, "open");
  assert.equal((await verificationsOf(attempt.id)).length, 0);
});

test("2. API dies after provider verify, before recordVerification: attempt is paid after one tick", async () => {
  const dying = newServer(["recordVerification"]);
  const { run, invoiceId } = await startAttempt();
  const { attemptId } = await run();
  const response = await callback(dying, attemptId, success(attemptId));

  assert.equal(resultStatus(response), "pending");
  assert.equal((await h.getAttempt(attemptId)).status, "verifying");
  assert.equal((await verificationsOf(attemptId)).length, 0);

  await h.setColumns("payment-attempts", attemptId, { updatedAt: ago(120_000) });
  await worker.tick();

  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal((await verificationsOf(attemptId)).length, 1);
  assert.equal((await paidEvents(invoiceId)).length, 1);
});

test("3. parallel duplicate callbacks leave one verification, one successKey and one paid event", async () => {
  for (let round = 0; round < 3; round += 1) {
    const { run, invoiceId } = await startAttempt();
    const { attemptId } = await run();
    const responses = await Promise.all([callback(server, attemptId, success(attemptId)), callback(server, attemptId, success(attemptId))]);

    for (const response of responses) assert.equal(resultStatus(response), "paid");

    assert.equal((await verificationsOf(attemptId)).length, 1);
    assert.equal(await h.count("payment-verifications", { and: [{ attempt: { equals: attemptId } }, { successKey: { exists: true } }] }), 1);
    assert.equal((await paidEvents(invoiceId)).length, 1);
    assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  }
});

test("4. amount mismatch: attempt failed AMOUNT_MISMATCH, invoice stays open", async () => {
  const { run, invoiceId } = await startAttempt();
  const { attemptId } = await run();

  scenarios[attemptId] = "mismatch";
  assert.equal(resultStatus(await callback(server, attemptId, success(attemptId))), "failed");
  await worker.tick();

  const attempt = await h.getAttempt(attemptId);

  assert.equal(attempt.status, "failed");
  assert.equal(attempt.failureCode, "AMOUNT_MISMATCH");
  assert.equal((await h.getInvoice(invoiceId)).status, "open");
  assert.equal((await paidEvents(invoiceId)).length, 0);
  // `mock` is not BNPL: no provider cancel is queued.
  assert.equal((await h.find("payment-tasks", { attempt: { equals: attemptId } })).length, 0);
});

test("5. customer cancels at the provider: attempt cancelled, invoice open", async () => {
  const { run, invoiceId } = await startAttempt();
  const { attemptId } = await run();

  scenarios[attemptId] = "cancelled";
  assert.equal(resultStatus(await callback(server, attemptId, { status: "cancelled", authority: `mock-${attemptId}` })), "cancelled");
  await worker.tick();

  assert.equal((await h.getAttempt(attemptId)).status, "cancelled");
  assert.equal((await h.getInvoice(invoiceId)).status, "open");
});

test("6. host handler throws: payment stays paid and the redispatch job delivers the event", async () => {
  const { run, invoiceId } = await startAttempt();
  const { attemptId } = await run();

  hostCalls.length = 0;
  hostFails = true;

  try {
    assert.equal(resultStatus(await callback(server, attemptId, success(attemptId))), "paid");
    // Without a transaction the dispatch runs detached from the commit: keep failing until it has run.
    await eventually(() => (hostCalls.length > 0 ? true : undefined));
  } finally {
    hostFails = false;
  }

  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal(hostCalls.length, 1);

  // Wait for the detached dispatch to record the failure.
  const [event] = await eventually(async () => {
    const events = await paidEvents(invoiceId);

    return events[0]?.lastError ? events : undefined;
  });

  assert.equal(event.dispatchedAt ?? null, null);
  assert.equal(event.lastError, "host handler exploded");

  // Events are redispatched once their last change is over 60 s old.
  const old = ago(120_000);

  await h.payload.db.updateOne({ collection: "payment-events", id: event.id, data: { createdAt: old, updatedAt: old }, returning: false });
  await h.payload.jobs.queue({ task: "payment-redispatch-events", input: {} });
  await h.payload.jobs.run({ silent: true });

  assert.equal(hostCalls.length, 2);
  assert.ok((await paidEvents(invoiceId))[0].dispatchedAt);
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
});

test("7. method disabled after start: the callback still verifies and pays", async () => {
  const { run, invoiceId, methodId } = await startAttempt();
  const { attemptId } = await run();

  await h.payload.update({ collection: "payment-methods", id: methodId, data: { isEnabled: false } });

  assert.equal(resultStatus(await callback(server, attemptId, success(attemptId))), "paid");
  assert.equal((await h.getAttempt(attemptId)).status, "paid");
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.equal((await verificationsOf(attemptId)).length, 1);
});
