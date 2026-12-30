import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq, getPayload } from "payload";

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
  const method = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
  const invoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: "race" }, owner: owner.id, amount: money(1_000_000) });
  const input = { invoiceId: invoice.id, methodId: String(method.id), ownerId: String(owner.id), idempotencyKey: "race-key", expectedPayable: money(1_000_000) };
  const results = await Promise.all(Array.from({ length: 5 }, () => client.payment.startAttempt(input, auth)));

  assert.equal(new Set(results.map((r) => r.attemptId)).size, 1);

  const rows = await payload.find({ collection: "payment-attempts", where: { invoice: { equals: invoice.id } }, limit: 0, pagination: false });

  assert.equal(rows.docs.length, 1);
});

test("concurrent attaches of different authorities: exactly one wins", async () => {
  const method = await payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m" } } });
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

const mock = mockAdapter();

/** An API server whose provider requests run `request`, which gets their number: 1 for the first. No `request`, no adapter. */
function raceServer(request, cms = createServiceClient(payload, serviceToken)) {
  let requests = 0;
  const { verify, inquiry, parseCallback, redact } = mock;

  return createPaymentServer({
    cms,
    sealPrivateKeys: [keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: request
      ? [defineAdapter({ ...mockDescriptor, capabilities: { inquiry: true } }, { request: (ctx) => request((requests += 1), ctx), verify, inquiry, parseCallback, redact })]
      : [],
    logger: createTestLogger({ level: "debug" }).logger,
    adapterTimeoutMs: 1_000,
  });
}

/** The answer of a provider that gives each request its own authority, as real gateways do. */
function answer(number, ctx) {
  const authority = `AUTH-${number}-${ctx.attempt.id}`;

  return { authority, redirect: { method: "GET", url: `https://mock.test/pay/${authority}` } };
}

let seq = 0;

/** The input of a start on a new invoice and method. */
async function startInput() {
  const method = await payload.create({
    collection: "payment-methods",
    data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "merchant-race" } },
  });
  const invoice = await createInvoice(await createLocalReq({}, payload), { ref: { type: "order", id: `race-s-${(seq += 1)}` }, owner: owner.id, amount: money(1_000_000) });

  return { invoiceId: invoice.id, methodId: String(method.id), ownerId: String(owner.id), idempotencyKey: "same-key", expectedPayable: money(1_000_000) };
}

/** The only attempt on the invoice. */
async function onlyAttempt(invoiceId) {
  const { docs } = await payload.find({ collection: "payment-attempts", where: { invoice: { equals: invoiceId } }, depth: 0 });

  assert.equal(docs.length, 1);

  return docs[0];
}

const countEvents = async (invoiceId, name) =>
  (await payload.count({ collection: "payment-events", where: { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] } })).totalDocs;

/** Asserts that the attempt is still open at the provider, that nobody was told of a failure, and that its payment settles. */
async function assertStillPayable(server, { invoiceId }, { attemptId, redirect }) {
  const stored = await onlyAttempt(invoiceId);

  assert.equal(String(stored.id), attemptId);
  assert.equal(stored.status, "redirected");
  assert.deepEqual(stored.redirect, redirect);
  assert.equal(await countEvents(invoiceId, "onAttemptFailed"), 0);

  const url = `https://api.example.test/payment/callback/${attemptId}?${new URLSearchParams({ status: "success", authority: stored.authority })}`;
  const response = await server.handleCallback(attemptId, new Request(url));

  assert.equal(new URL(response.headers.get("Location")).searchParams.get("status"), "paid");
  assert.equal((await onlyAttempt(invoiceId)).status, "paid");
  assert.equal(await countEvents(invoiceId, "onInvoicePaid"), 1);
}

test("concurrent start with one key returns the same redirect to both", async () => {
  let requests = 0;
  const server = raceServer(async (number, ctx) => {
    requests = number;
    await new Promise((resolve) => setTimeout(resolve, 20));

    return answer(number, ctx);
  });
  const input = await startInput();
  const [first, second] = await Promise.all([server.start(input), server.start(input)]);

  assert.equal(requests, 2, "both starts reached the provider, so the attach really raced");
  assert.equal(first.kind, "redirect");
  assert.deepEqual(second, first);

  const stored = await payload.findByID({ collection: "payment-attempts", id: first.attemptId });

  assert.equal(stored.status, "redirected");
  assert.equal(stored.redirect.url, first.redirect.url);
});

const losers = {
  "times out": () => new Promise(() => {}),
  throws: () => Promise.reject(new Error("gateway down")),
};

for (const [name, fail] of Object.entries(losers)) {
  test(`a start whose provider request ${name} gets the redirect of the start that attached first`, async () => {
    const bothAsked = Promise.withResolvers();
    const attached = Promise.withResolvers();
    const server = raceServer(async (number, ctx) => {
      if (number === 1) {
        await bothAsked.promise;

        return answer(number, ctx);
      }
      bothAsked.resolve();
      await attached.promise;

      return fail();
    });
    const input = await startInput();
    const starts = [server.start(input), server.start(input)];
    const winner = await Promise.any(starts);

    attached.resolve();
    for (const result of await Promise.all(starts)) assert.deepEqual(result, winner);
    await assertStillPayable(server, input, winner);
  });
}

const lateAnswers = { ...losers, "is answered": answer };

for (const [name, end] of Object.entries(lateAnswers)) {
  test(`a losing start that ${name} after the customer paid tells of the payment, and so does the same key`, async () => {
    const bothAsked = Promise.withResolvers();
    const paid = Promise.withResolvers();
    let requests = 0;
    const server = raceServer(async (number, ctx) => {
      requests = number;
      if (number === 1) {
        await bothAsked.promise;

        return answer(number, ctx);
      }
      bothAsked.resolve();
      await paid.promise;

      return end(number, ctx);
    });
    const input = await startInput();
    const starts = [server.start(input), server.start(input)];
    const settled = Promise.allSettled(starts);

    await assertStillPayable(server, input, await Promise.any(starts));
    paid.resolve();

    const refusal = (await settled).find((result) => result.status === "rejected")?.reason;

    // Not the error of the provider: it looks like the one of an attempt that has ended, and a new key would pay twice.
    assert.equal(refusal?.code, "INVALID_TRANSITION");
    assert.deepEqual(refusal.details, { attemptId: String((await onlyAttempt(input.invoiceId)).id), status: "paid" });
    await assert.rejects(server.start(input), (error) => error.code === "INVALID_TRANSITION" && error.details.status === "paid");
    assert.equal(requests, 2, "the repeated start did not reach the provider");
    assert.equal((await onlyAttempt(input.invoiceId)).status, "paid");
  });
}

test("a start on a server without the adapter gets the redirect of the start that attached first", async () => {
  const server = raceServer(answer);
  const cms = createServiceClient(payload, serviceToken);
  const input = await startInput();
  let winner;
  // The other server attaches after this one was told that the attempt is `created`.
  const startAttempt = async (...args) => {
    const started = await cms.payment.startAttempt(...args);

    winner ??= await server.start(input);

    return started;
  };
  const loser = await raceServer(undefined, { payment: { ...cms.payment, startAttempt } }).start(input);

  assert.deepEqual(loser, winner);
  await assertStillPayable(server, input, winner);
});

test("when a start fails before the other one attached, no redirect leaves", async () => {
  const failed = Promise.withResolvers();
  const bothAsked = Promise.withResolvers();
  const server = raceServer(async (number, ctx) => {
    if (number === 2) {
      bothAsked.resolve();
      throw new Error("gateway down");
    }
    await bothAsked.promise;
    await failed.promise;

    return answer(number, ctx);
  });
  const input = await startInput();
  const starts = [server.start(input), server.start(input)];

  await Promise.race(starts).catch(() => failed.resolve());

  const codes = (await Promise.allSettled(starts)).map(({ reason }) => reason?.code);

  assert.deepEqual(codes.sort(), ["GATEWAY_ERROR", "INVALID_TRANSITION"]);

  const stored = await onlyAttempt(input.invoiceId);

  assert.equal(stored.status, "failed");
  assert.equal(stored.authority ?? null, null);
  assert.equal(await countEvents(input.invoiceId, "onAttemptFailed"), 1);
});

test("an authority that cannot be stored leaves the attempt as it was, and the same key goes on", async () => {
  // The endpoints answer with the instance that Payload keeps for the config, not with the one of the fixture.
  const { db } = await getPayload({ config: payload.config });
  const { updateOne } = db;
  const server = raceServer(answer);
  const input = await startInput();

  db.updateOne = async function (args) {
    if (args.collection !== "payment-attempts" || !args.data.authority) return updateOne.call(this, args);
    throw new Error("database is locked");
  };

  try {
    await assert.rejects(server.start(input));
  } finally {
    db.updateOne = updateOne;
  }

  const stored = await onlyAttempt(input.invoiceId);

  // Half an attach would be a `redirected` attempt that nobody can pay, ask about or start again.
  assert.deepEqual([stored.status, stored.authority ?? null, stored.redirect ?? null], ["created", null, null]);
  await assertStillPayable(server, input, await server.start(input));
});
