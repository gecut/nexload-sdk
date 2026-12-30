import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq } from "payload";

import { isPaymentError } from "../../dist/index.js";
import { cancelInvoice, createInvoice } from "../../dist/payload/index.js";

import { createPaymentTestPayload } from "./fixture.mjs";

const ATTEMPT_TTL_MS = 30 * 60 * 1000;

const dir = await mkdtemp(path.join(tmpdir(), "payment-start-"));
const { payload, owner, client, serviceToken, destroy } = await createPaymentTestPayload({ dir });

test.after(async () => {
  await destroy();
  await rm(dir, { recursive: true, force: true });
});

const money = (amount, unit = "IRR") => ({ amount, unit });
const ownerId = String(owner.id);
const auth = { headers: { Authorization: `Bearer ${serviceToken}` } };
const list = (input) => client.payment.listMethods(input, auth);
const start = (input) => client.payment.startAttempt({ ownerId, ...input }, auth);
const attach = (input) => client.payment.attachAuthority(input, auth);
const fail = (input) => client.payment.failAttempt(input, auth);
const req = async () => createLocalReq({}, payload);
const findAttempts = (where) => payload.find({ collection: "payment-attempts", where, depth: 0, limit: 0, pagination: false });
const getAttempt = (id) => payload.findByID({ collection: "payment-attempts", id, depth: 0 });
const setAttempt = (id, data) => payload.update({ collection: "payment-attempts", id, data });
const rawMethod = (id) => payload.db.findOne({ collection: "payment-methods", where: { id: { equals: id } } });

/** Operation errors cross the in-process client as typed errors; match by code wherever it surfaces. */
const operationCode = (code) => (error) => {
  const actual = error?.code ?? error?.cause?.code;

  assert.equal(actual === code || (isPaymentError(error) && error.code === code), true, `expected ${code}, got ${error?.name} ${actual} ${error?.message}`);

  return true;
};

let seq = 0;
const key = () => `key-${(seq += 1)}`;

const newInvoice = async (input = {}) =>
  createInvoice(await req(), { ref: { type: "order", id: `o-${(seq += 1)}` }, owner: owner.id, amount: money(1_000_000), ...input });

const createMethod = (data = {}) =>
  payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", ...((data.type ?? "mock") === "card-to-card" ? {} : { credentialsInput: { merchant: "m" } }), ...data } });

const createCardMethod = (data = {}) =>
  createMethod({
    type: "card-to-card",
    title: "Card",
    cards: [
      { number: "6037991111111111", holderName: "Off", bankName: "Melli", isEnabled: false },
      { number: "6037992222222222", holderName: "Ali", bankName: "Mellat", isEnabled: true },
      { number: "6037993333333333", holderName: "Sara", bankName: "Saman", isEnabled: true },
    ],
    ...data,
  });

const redirect = { method: "GET", url: "https://mock.test/pay/AUTH" };

test("gateway start freezes amounts, returns sealed credentials and sets expiresAt", async () => {
  const method = await createMethod({ title: "Mock +5", adjustmentPercent: 5, credentialsInput: { merchant: "m-1" } });
  const invoice = await newInvoice();
  const before = Date.now();
  const r = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_050_000) });

  assert.equal(r.status, "created");
  assert.deepEqual(r.payable, money(1_050_000));
  assert.equal(r.methodType, "mock");
  assert.equal(r.mode, "sandbox");
  assert.equal(r.sealedCredentials, (await rawMethod(method.id)).sealedCredentials);
  assert.equal(typeof r.sealedCredentials, "string");
  assert.equal(r.card, undefined);
  assert.equal(r.redirect, undefined);
  assert.equal(r.items, undefined);

  const stored = await getAttempt(r.attemptId);

  assert.deepEqual(stored.methodSnapshot, { type: "mock", title: "Mock +5", adjustmentPercent: 5, mode: "sandbox" });
  assert.deepEqual(stored.baseAmount, money(1_000_000));
  assert.deepEqual(stored.adjustmentAmount, money(50_000));
  assert.deepEqual(stored.payableAmount, money(1_050_000));
  assert.equal(String(stored.invoice), invoice.id);
  assert.equal(String(stored.method), String(method.id));

  const ttl = new Date(stored.expiresAt).getTime() - before;

  assert.ok(ttl >= ATTEMPT_TTL_MS && ttl < ATTEMPT_TTL_MS + 60_000, `expiresAt is now + 30 min (got ${ttl} ms)`);
});

test("expectedPayable in another unit is converted before comparing", async () => {
  const method = await createMethod({ adjustmentPercent: 5 });
  const invoice = await newInvoice();
  const r = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(105_000, "IRT") });

  assert.deepEqual(r.payable, money(1_050_000));
});

test("invoice items are returned when present", async () => {
  const method = await createMethod();
  const items = [{ id: "a", title: "A", quantity: 2, unitPrice: money(500) }];
  const invoice = await newInvoice({ amount: money(1000), items });
  const r = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1000) });

  assert.deepEqual(r.items, items);
});

test("same key returns same attempt", async () => {
  const method = await createMethod();
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) };
  const first = await start(input);
  const second = await start(input);

  assert.equal(second.attemptId, first.attemptId);
  assert.equal(second.redirect, undefined);
  assert.equal((await findAttempts({ invoice: { equals: invoice.id } })).docs.length, 1);

  await attach({ attemptId: first.attemptId, authority: `AUTH-${seq}`, redirect });

  const third = await start(input);

  assert.equal(third.attemptId, first.attemptId);
  assert.equal(third.status, "redirected");
  assert.deepEqual(third.redirect, redirect);
  assert.equal(third.sealedCredentials, first.sealedCredentials);
});

test("same key, different method → IDEMPOTENCY_CONFLICT", async () => {
  const a = await createMethod({ title: "A" });
  const b = await createMethod({ title: "B" });
  const invoice = await newInvoice();
  const idempotencyKey = key();
  const first = await start({ invoiceId: invoice.id, methodId: String(a.id), idempotencyKey, expectedPayable: money(1_000_000) });

  await assert.rejects(
    start({ invoiceId: invoice.id, methodId: String(b.id), idempotencyKey, expectedPayable: money(1_000_000) }),
    operationCode("IDEMPOTENCY_CONFLICT"),
  );
  await assert.rejects(
    start({ invoiceId: invoice.id, methodId: String(a.id), idempotencyKey, expectedPayable: money(1_000_001) }),
    operationCode("IDEMPOTENCY_CONFLICT"),
  );

  const attempts = await findAttempts({ invoice: { equals: invoice.id } });

  assert.deepEqual(attempts.docs.map((doc) => String(doc.id)), [first.attemptId]);
});

test("same key on another invoice is a separate attempt", async () => {
  const method = await createMethod();
  const idempotencyKey = key();
  const one = await start({ invoiceId: (await newInvoice()).id, methodId: String(method.id), idempotencyKey, expectedPayable: money(1_000_000) });
  const two = await start({ invoiceId: (await newInvoice()).id, methodId: String(method.id), idempotencyKey, expectedPayable: money(1_000_000) });

  assert.notEqual(one.attemptId, two.attemptId);
});

test("expectedPayable differs from current price → PRICE_CHANGED", async () => {
  const method = await createMethod({ adjustmentPercent: 5 });
  const invoice = await newInvoice();
  const listed = await list({ invoiceId: invoice.id, ownerId });
  const shown = listed.methods.find((m) => m.methodId === String(method.id));

  assert.deepEqual(shown.payable, money(1_050_000));

  await payload.update({ collection: "payment-methods", id: method.id, data: { adjustmentPercent: 6 } });

  await assert.rejects(
    start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: shown.payable }),
    operationCode("PRICE_CHANGED"),
  );
  // An IRR amount with no whole IRT equivalent can never match an IRT invoice.
  const irtInvoice = await newInvoice({ amount: money(100_000, "IRT") });

  await assert.rejects(
    start({ invoiceId: irtInvoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_060_005) }),
    operationCode("PRICE_CHANGED"),
  );
  assert.equal((await findAttempts({ invoice: { in: [invoice.id, irtInvoice.id] } })).docs.length, 0);

  const r = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_060_000) });

  assert.deepEqual(r.payable, money(1_060_000));
});

test("amounts frozen after method edit", async () => {
  const method = await createMethod({ adjustmentPercent: 5 });
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_050_000) };
  const first = await start(input);

  await payload.update({ collection: "payment-methods", id: method.id, data: { adjustmentPercent: 10 } });

  const stored = await getAttempt(first.attemptId);

  assert.deepEqual(stored.payableAmount, money(1_050_000));
  assert.deepEqual(stored.adjustmentAmount, money(50_000));
  assert.equal(stored.methodSnapshot.adjustmentPercent, 5);

  const replay = await start(input);

  assert.equal(replay.attemptId, first.attemptId);
  assert.deepEqual(replay.payable, money(1_050_000));
});

test("card-to-card start returns the first enabled card and snapshots it", async () => {
  const method = await createCardMethod();
  const invoice = await newInvoice();
  const r = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

  assert.equal(r.methodType, "card-to-card");
  assert.equal(r.sealedCredentials, null);
  assert.deepEqual(r.card, { number: "6037992222222222", holderName: "Ali", bankName: "Mellat" });

  const stored = await getAttempt(r.attemptId);

  assert.deepEqual(stored.destinationCard, { number: "6037992222222222", holderName: "Ali", bankName: "Mellat" });

  // The snapshot survives a later change to the method's cards, as long as its card is still in use.
  await payload.update({
    collection: "payment-methods",
    id: method.id,
    data: {
      cards: [
        { number: "6037994444444444", holderName: "N", bankName: "N", isEnabled: true },
        { number: "6037992222222222", holderName: "Renamed", bankName: "Renamed", isEnabled: true },
      ],
    },
  });

  const replay = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: (await getAttempt(r.attemptId)).idempotencyKey, expectedPayable: money(1_000_000) });

  assert.deepEqual(replay.card, r.card);
});

test("REVIEW_PENDING while a card-to-card attempt awaits review", async () => {
  const card = await createCardMethod();
  const gateway = await createMethod();
  const invoice = await newInvoice();
  const c2c = await start({ invoiceId: invoice.id, methodId: String(card.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

  // submitCardToCard lands in a later task; set the state it produces directly.
  await setAttempt(c2c.attemptId, { status: "awaiting-review" });
  await payload.update({ collection: "payment-invoices", id: invoice.id, data: { status: "awaiting-review" } });

  for (const methodId of [String(gateway.id), String(card.id)]) {
    await assert.rejects(start({ invoiceId: invoice.id, methodId, idempotencyKey: key(), expectedPayable: money(1_000_000) }), operationCode("REVIEW_PENDING"));
  }

  // An attempt awaiting review blocks other paths even if the invoice status lags behind.
  const other = await newInvoice();
  const pending = await start({ invoiceId: other.id, methodId: String(card.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

  await setAttempt(pending.attemptId, { status: "awaiting-review" });
  await assert.rejects(
    start({ invoiceId: other.id, methodId: String(gateway.id), idempotencyKey: key(), expectedPayable: money(1_000_000) }),
    operationCode("REVIEW_PENDING"),
  );

  // Replaying the pending attempt's own key still returns it.
  const replay = await start({ invoiceId: invoice.id, methodId: String(card.id), idempotencyKey: (await getAttempt(c2c.attemptId)).idempotencyKey, expectedPayable: money(1_000_000) });

  assert.equal(replay.attemptId, c2c.attemptId);
  assert.equal(replay.status, "awaiting-review");
});

test("a second payment may start while the first is verified, unless the plugin blocks it", async () => {
  const method = await createMethod();
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), expectedPayable: money(1_000_000) };
  const first = await start({ ...input, idempotencyKey: key() });

  await attach({ attemptId: first.attemptId, authority: `AUTH-${seq}`, redirect });
  await client.payment.beginVerify({ attemptId: first.attemptId }, auth);
  assert.equal((await start({ ...input, idempotencyKey: key() })).status, "created");
});

test("start returns the reference of the invoice, also for a repeated start", async () => {
  const method = await createMethod();
  const invoice = await newInvoice({ ref: { type: "order", id: "o-ref" } });
  const input = { invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) };

  for (const round of ["first", "repeated"]) assert.deepEqual((await start(input)).ref, { type: "order", id: "o-ref" }, round);
});

test("disabled method → METHOD_UNAVAILABLE", async () => {
  const disabled = await createMethod({ isEnabled: false });
  const tooSmall = await createMethod({ maxAmount: money(1000) });
  const invoice = await newInvoice();

  for (const methodId of [String(disabled.id), String(tooSmall.id), "987654"]) {
    await assert.rejects(start({ invoiceId: invoice.id, methodId, idempotencyKey: key(), expectedPayable: money(1_000_000) }), operationCode("METHOD_UNAVAILABLE"));
  }
});

test("NOT_OWNER before any idempotent replay; closed invoices refuse new attempts", async () => {
  const method = await createMethod();
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) };

  await start(input);
  await assert.rejects(start({ ...input, ownerId: "999999" }), operationCode("NOT_OWNER"));

  const expired = await newInvoice({ expiresAt: new Date(Date.now() - 1000) });

  await assert.rejects(start({ ...input, invoiceId: expired.id, idempotencyKey: key() }), operationCode("INVOICE_EXPIRED"));

  const cancelled = await newInvoice();

  await cancelInvoice(await req(), cancelled.id);
  await assert.rejects(start({ ...input, invoiceId: cancelled.id, idempotencyKey: key() }), operationCode("INVOICE_NOT_OPEN"));
});

test("attachAuthority moves created → redirected and stores redirect; repeat is idempotent", async () => {
  const method = await createMethod();
  const invoice = await newInvoice();
  const { attemptId } = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });
  const authority = `AUTH-${seq}`;
  const postRedirect = { method: "POST", url: "https://mock.test/startpay", fields: { RefId: authority } };

  assert.deepEqual(await attach({ attemptId, authority, redirect: postRedirect, providerRef: { trackingCode: "T1" } }), { status: "redirected" });

  const stored = await getAttempt(attemptId);

  assert.equal(stored.status, "redirected");
  assert.equal(stored.authority, authority);
  assert.equal(stored.authorityKey, `mock:${authority}`);
  assert.deepEqual(stored.redirect, postRedirect);
  assert.deepEqual(stored.providerRef, { trackingCode: "T1" });

  assert.deepEqual(await attach({ attemptId, authority, redirect: postRedirect }), { status: "redirected" });
  assert.deepEqual((await getAttempt(attemptId)).providerRef, { trackingCode: "T1" });

  await assert.rejects(attach({ attemptId, authority: "OTHER", redirect }), operationCode("INVALID_TRANSITION"));
  assert.equal((await getAttempt(attemptId)).authority, authority);
});

test("attachAuthority on non-created attempt → INVALID_TRANSITION", async () => {
  const method = await createMethod();
  const card = await createCardMethod();
  const invoice = await newInvoice();
  const { attemptId } = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

  await fail({ attemptId, code: "GATEWAY_TIMEOUT" });
  await assert.rejects(attach({ attemptId, authority: `AUTH-${seq}`, redirect }), operationCode("INVALID_TRANSITION"));
  assert.equal((await getAttempt(attemptId)).status, "failed");

  const c2c = await start({ invoiceId: invoice.id, methodId: String(card.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

  await assert.rejects(attach({ attemptId: c2c.attemptId, authority: `AUTH-C-${seq}`, redirect }), operationCode("INVALID_TRANSITION"));
  await assert.rejects(attach({ attemptId: "987654", authority: "A", redirect }), operationCode("ATTEMPT_NOT_FOUND"));
});

test("failAttempt sets failed with failureCode", async () => {
  const method = await createMethod();
  const invoice = await newInvoice();
  const created = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

  assert.deepEqual(await fail({ attemptId: created.attemptId, code: "GATEWAY_TIMEOUT" }), { status: "failed" });

  const stored = await getAttempt(created.attemptId);

  assert.equal(stored.status, "failed");
  assert.equal(stored.failureCode, "GATEWAY_TIMEOUT");
  assert.deepEqual(await fail({ attemptId: created.attemptId, code: "GATEWAY_TIMEOUT" }), { status: "failed" });
  await assert.rejects(fail({ attemptId: created.attemptId, code: "GATEWAY_ERROR" }), operationCode("INVALID_TRANSITION"));
  assert.equal((await getAttempt(created.attemptId)).failureCode, "GATEWAY_TIMEOUT");

  const redirected = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

  await attach({ attemptId: redirected.attemptId, authority: `AUTH-${seq}`, redirect });
  // The customer may be paying at the provider now, so another start of this key cannot end the attempt.
  await assert.rejects(fail({ attemptId: redirected.attemptId, code: "GATEWAY_ERROR" }), operationCode("INVALID_TRANSITION"));
  assert.equal((await getAttempt(redirected.attemptId)).status, "redirected");

  const paid = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

  await setAttempt(paid.attemptId, { status: "paid" });
  await assert.rejects(fail({ attemptId: paid.attemptId, code: "X" }), operationCode("INVALID_TRANSITION"));
  await assert.rejects(fail({ attemptId: "987654", code: "X" }), operationCode("ATTEMPT_NOT_FOUND"));
});

/**
 * Puts a fresh `created` gateway attempt into one of the states where it must not reach the
 * provider, and returns the expected startAttempt replay refusal.
 */
const staleStates = {
  "invoice cancelled": async ({ invoice }) => {
    await cancelInvoice(await req(), invoice.id);

    return "INVOICE_NOT_OPEN";
  },
  "invoice paid by another attempt": async ({ invoice, method }) => {
    const other = await start({ invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

    await setAttempt(other.attemptId, { status: "paid" });
    await payload.update({ collection: "payment-invoices", id: invoice.id, data: { status: "paid" } });

    return "INVOICE_NOT_OPEN";
  },
  "another attempt awaiting review": async ({ invoice, card }) => {
    const other = await start({ invoiceId: invoice.id, methodId: String(card.id), idempotencyKey: key(), expectedPayable: money(1_000_000) });

    // Attempt only: the attempt check must hold even if the invoice status lags behind.
    await setAttempt(other.attemptId, { status: "awaiting-review" });

    return "REVIEW_PENDING";
  },
  "attempt expired": async ({ attemptId }) => {
    await setAttempt(attemptId, { expiresAt: new Date(Date.now() - 1000).toISOString() });

    return "INVALID_TRANSITION";
  },
};

async function staleAttempt(state) {
  const method = await createMethod({ credentialsInput: { merchant: "m-1" } });
  const card = await createCardMethod();
  const invoice = await newInvoice();
  const input = { invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) };
  const { attemptId } = await start(input);
  const code = await staleStates[state]({ invoice, method, card, attemptId });

  return { input, attemptId, code };
}

for (const state of Object.keys(staleStates)) {
  test(`replaying a created attempt's key is refused when ${state}`, async () => {
    const { input, attemptId, code } = await staleAttempt(state);

    await assert.rejects(start(input), operationCode(code));
    assert.equal((await getAttempt(attemptId)).status, "created");
  });

  test(`attachAuthority is refused when ${state}`, async () => {
    const { attemptId } = await staleAttempt(state);

    await assert.rejects(attach({ attemptId, authority: `AUTH-${seq}`, redirect }), operationCode("INVALID_TRANSITION"));

    const stored = await getAttempt(attemptId);

    assert.equal(stored.status, "created");
    assert.equal(stored.authority ?? null, null);
  });
}

/** What closes an invoice for a customer who already has a redirect, and the code that a new start gets then. */
const closedInvoices = {
  paid: ["INVOICE_NOT_OPEN", (id) => payload.update({ collection: "payment-invoices", id, data: { status: "paid" } })],
  cancelled: ["INVOICE_NOT_OPEN", async (id) => cancelInvoice(await req(), id)],
  expired: ["INVOICE_EXPIRED", (id) => payload.update({ collection: "payment-invoices", id, data: { expiresAt: new Date(Date.now() - 1000).toISOString() } })],
};

for (const [state, [code, close]] of Object.entries(closedInvoices)) {
  test(`replaying a redirected attempt is refused like a new start once the invoice is ${state}, and its time to pay stays`, async () => {
    const method = await createMethod();
    const invoice = await newInvoice();
    const input = { invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: key(), expectedPayable: money(1_000_000) };
    const { attemptId } = await start(input);

    await attach({ attemptId, authority: `AUTH-${seq}`, redirect });
    assert.deepEqual((await start(input)).redirect, redirect, "the invoice is open");

    const before = await getAttempt(attemptId);

    await close(invoice.id);
    await assert.rejects(start(input), operationCode(code));
    await assert.rejects(start({ ...input, idempotencyKey: key() }), operationCode(code));

    const after = await getAttempt(attemptId);

    assert.deepEqual([after.status, after.redirectedAt, after.nextReconcileAt], ["redirected", before.redirectedAt, before.nextReconcileAt]);
  });
}
