import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq } from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapter, mockDescriptor } from "../../dist/index.js";
import { createInvoice } from "../../dist/payload/index.js";
import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

import { createPaymentTestPayload, createServiceClient, usesTransactions } from "./fixture.mjs";

// Own process: a second Payload instance in one process does not get its schema pushed.
// SQLite runs without transactions here (libsql fails concurrent ones with SQLITE_BUSY), and Postgres runs with them,
// as in production. The unique `idempotencyScope` index decides the race on both. On Postgres the losing insert waits
// for the winner's commit and then aborts its own transaction, so the winner's attempt is read after the rollback.
const dir = await mkdtemp(path.join(tmpdir(), "payment-start-race-"));
const { payload, owner, client, serviceToken, keys, destroy } = await createPaymentTestPayload({ dir, transactions: false });

test.after(async () => {
  await destroy();
  await rm(dir, { recursive: true, force: true });
});

const money = (amount, unit = "IRR") => ({ amount, unit });
const auth = { headers: { Authorization: `Bearer ${serviceToken}` } };

test("the races run in transactions on Postgres", async () => {
  assert.equal(await usesTransactions(payload), process.env.NEXLOAD_TEST_DB === "postgres");
});

test("concurrent starts with one key create one attempt", async () => {
  const method = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox" } });
  const invoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: "race" }, owner: owner.id, amount: money(1_000_000) });
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId: String(owner.id), idempotencyKey: "race-key", expectedPayable: money(1_000_000) };
  const results = await Promise.all(Array.from({ length: 5 }, () => client.payment.startAttempt(input, auth)));

  assert.equal(new Set(results.map((r) => r.attemptId)).size, 1);

  const rows = await payload.find({ collection: "payment-attempts", where: { invoice: { equals: invoice.id } }, limit: 0, pagination: false });

  assert.equal(rows.docs.length, 1);
});

test("concurrent attaches of different authorities: exactly one wins", async () => {
  const method = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox" } });
  const invoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: "race-2" }, owner: owner.id, amount: money(1_000_000) });
  const { attemptId } = await client.payment.startAttempt(
    { invoiceId: invoice.id, methodId: String(method.id), ownerId: String(owner.id), idempotencyKey: "k", expectedPayable: money(1_000_000) },
    auth,
  );
  const redirect = { method: "GET", url: "https://mock.test/pay" };
  const authorities = ["A-1", "A-2", "A-3"];
  const results = await Promise.allSettled(authorities.map((authority) => client.payment.attachAuthority({ attemptId, authority, redirect }, auth)));
  const stored = await payload.findByID({ collection: "payment-attempts", id: attemptId });

  assert.equal(stored.status, "redirected");
  assert.deepEqual(
    results.map((r) => r.status),
    authorities.map((authority) => (authority === stored.authority ? "fulfilled" : "rejected")),
  );
  for (const r of results.filter((r) => r.status === "rejected")) assert.equal(r.reason?.code ?? r.reason?.cause?.code, "INVALID_TRANSITION");
});

test("concurrent start with one key returns the same redirect to both", async () => {
  const mock = mockAdapter();
  let requests = 0;
  // Every provider request answers a different authority, as real gateways do.
  const unique = defineAdapter({ ...mockDescriptor, capabilities: { inquiry: true } }, {
    request: async (ctx) => {
      requests += 1;

      const authority = `AUTH-${requests}-${ctx.attempt.id}`;

      await new Promise((resolve) => setTimeout(resolve, 20));

      return { authority, redirect: { method: "GET", url: `https://mock.test/pay/${authority}` } };
    },
    verify: mock.verify,
    inquiry: mock.inquiry,
    parseCallback: mock.parseCallback,
    redact: mock.redact,
  });
  const server = createPaymentServer({
    cms: createServiceClient(payload, serviceToken),
    sealPrivateKeys: [keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [unique],
    logger: createTestLogger({ level: "debug" }).logger,
  });
  const method = await payload.create({
    collection: "payment-methods",
    data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "merchant-race" } },
  });
  const invoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: "race-3" }, owner: owner.id, amount: money(1_000_000) });
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId: String(owner.id), idempotencyKey: "same-key", expectedPayable: money(1_000_000) };
  const [first, second] = await Promise.all([server.start(input), server.start(input)]);

  assert.equal(requests, 2, "both starts reached the provider, so the attach really raced");
  assert.equal(first.kind, "redirect");
  assert.deepEqual(second, first);

  const stored = await payload.findByID({ collection: "payment-attempts", id: first.attemptId });

  assert.equal(stored.status, "redirected");
  assert.equal(stored.redirect.url, first.redirect.url);
});
