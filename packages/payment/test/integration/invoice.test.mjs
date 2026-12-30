import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq, initTransaction, killTransaction } from "payload";
import { z } from "zod";

import { defineAdapterDescriptor, isPaymentError, mockDescriptor } from "../../dist/index.js";
import { cancelInvoice, createInvoice } from "../../dist/payload/index.js";

import { createPaymentTestPayload } from "./fixture.mjs";

const bnplDescriptor = defineAdapterDescriptor({
  type: "bnpl-test",
  unit: "IRT",
  credentials: z.object({ token: z.string().min(1) }),
  capabilities: { eligibility: true },
  timing: { verifyDeadlineMs: 600_000, reconcileAfterMs: 60_000 },
  requiresItems: true,
});

const dir = await mkdtemp(path.join(tmpdir(), "payment-invoice-"));
const { payload, owner, client, serviceToken, destroy } = await createPaymentTestPayload({ dir, methodTypes: [mockDescriptor, bnplDescriptor] });

test.after(async () => {
  await destroy();
  await rm(dir, { recursive: true, force: true });
});

const money = (amount, unit = "IRR") => ({ amount, unit });
const paymentCode = (code) => (error) => isPaymentError(error) && error.code === code;
const ownerId = String(owner.id);
const list = (input) => client.payment.listMethods(input, { headers: { Authorization: `Bearer ${serviceToken}` } });
const req = async () => createLocalReq({}, payload);
const rawMethod = (id) => payload.db.findOne({ collection: "payment-methods", where: { id: { equals: id } } });

let seq = 0;

const newInvoice = async (input = {}) =>
  createInvoice(await req(), { ref: { type: "order", id: `o-${(seq += 1)}` }, owner: owner.id, amount: money(1_000_000), ...input });

const createMethod = (data = {}) =>
  payload.create({ collection: "payment-methods", data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", ...((data.type ?? "mock") === "card-to-card" ? {} : { credentialsInput: { merchant: "m" } }), ...data } });

async function resetMethods() {
  await payload.delete({ collection: "payment-methods", where: { id: { exists: true } } });
}

/** Operation errors cross the in-process client as typed errors; match by code wherever it surfaces. */
const operationCode = (code) => (error) => {
  assert.equal(error?.code === code || paymentCode(code)(error) || error?.cause?.code === code, true, `expected ${code}, got ${error?.name} ${error?.code} ${error?.message}`);

  return true;
};

const items = [
  { id: "a", title: "A", quantity: 2, unitPrice: money(300) },
  { id: "b", title: "B", quantity: 1, unitPrice: money(400) },
];

test("items must sum to amount", async () => {
  await assert.rejects(newInvoice({ amount: money(1500), items }), paymentCode("ITEMS_SUM_MISMATCH"));

  const invoice = await newInvoice({ amount: money(1000), items });

  assert.deepEqual(invoice.items, items);
  assert.equal(invoice.status, "open");

  const stored = await payload.db.findOne({ collection: "payment-invoices", where: { id: { equals: invoice.id } } });

  assert.deepEqual(stored.items.map((item) => item.itemId), ["a", "b"]);
});

test("items in another unit are converted before summing", async () => {
  // 100 IRT × 2 = 2000 IRR
  const invoice = await newInvoice({ amount: money(2000), items: [{ id: "x", title: "X", quantity: 2, unitPrice: money(100, "IRT") }] });

  assert.equal(invoice.items.length, 1);
});

test("listMethods filters and prices", async () => {
  await resetMethods();
  await createMethod({ title: "Mock +5", adjustmentPercent: 5, sortOrder: 1 });
  await createMethod({ title: "Disabled", isEnabled: false });
  await createMethod({ title: "Too small", maxAmount: money(1000) });
  await createMethod({ title: "BNPL", type: "bnpl-test", credentialsInput: { token: "t" } });

  const invoice = await newInvoice();
  const r = await list({ invoiceId: invoice.id, ownerId });

  assert.deepEqual(r.methods.map((m) => m.title), ["Mock +5"]);
  assert.equal(r.methods[0].payable.amount, 1_050_000);
  assert.deepEqual(r.methods[0].adjustment, { percent: 5, amount: money(50_000) });
  assert.equal(r.methods[0].sealedCredentials, null);
  assert.equal(r.methods[0].requiresItems, false);
  assert.equal(r.methods[0].eligibilityCheck, false);
  assert.deepEqual(r.invoice, { id: invoice.id, amount: money(1_000_000), status: "open", hasItems: false });
});

test("methods sort by sortOrder then title", async () => {
  await resetMethods();
  await createMethod({ title: "B", sortOrder: 1 });
  await createMethod({ title: "A", sortOrder: 1 });
  await createMethod({ title: "Z", sortOrder: 0 });

  const invoice = await newInvoice();
  const r = await list({ invoiceId: invoice.id, ownerId });

  assert.deepEqual(r.methods.map((m) => m.title), ["Z", "A", "B"]);
});

test("min and max amounts compare against payable in the invoice unit", async () => {
  await resetMethods();
  await createMethod({ title: "In range", minAmount: money(100, "IRT"), maxAmount: money(2_000_000) });
  await createMethod({ title: "Min above", minAmount: money(200_000, "IRT") });

  const invoice = await newInvoice();
  const r = await list({ invoiceId: invoice.id, ownerId });

  assert.deepEqual(r.methods.map((m) => m.title), ["In range"]);
});

test("requiresItems method appears only when invoice has items, with its sealed blob", async () => {
  await resetMethods();

  const bnpl = await createMethod({ title: "BNPL", type: "bnpl-test", credentialsInput: { token: "t" } });
  const plain = await newInvoice();
  const withItems = await newInvoice({ amount: money(1000), items });
  const none = await list({ invoiceId: plain.id, ownerId });
  const some = await list({ invoiceId: withItems.id, ownerId });

  assert.deepEqual(none.methods, []);
  assert.equal(some.invoice.hasItems, true);
  assert.equal(some.methods.length, 1);
  assert.equal(some.methods[0].requiresItems, true);
  assert.equal(some.methods[0].eligibilityCheck, true);

  const raw = await rawMethod(bnpl.id);

  assert.equal(typeof raw.sealedCredentials, "string");
  assert.equal(some.methods[0].sealedCredentials, raw.sealedCredentials);
});

test("card-to-card is listed only with an enabled card", async () => {
  await resetMethods();
  await createMethod({ title: "No cards", type: "card-to-card" });
  await createMethod({ title: "Disabled card", type: "card-to-card", cards: [{ number: "6037991111111111", holderName: "A", bankName: "B", isEnabled: false }] });
  await createMethod({ title: "Has card", type: "card-to-card", cards: [{ number: "6037992222222222", holderName: "A", bankName: "B", isEnabled: true }] });

  const invoice = await newInvoice();
  const r = await list({ invoiceId: invoice.id, ownerId });

  assert.deepEqual(r.methods.map((m) => m.title), ["Has card"]);
  assert.equal(r.methods[0].requiresItems, false);
  assert.equal(r.methods[0].eligibilityCheck, false);
  assert.equal(r.methods[0].sealedCredentials, null);
});

test("NOT_OWNER for another owner; INVOICE_NOT_OPEN for cancelled; INVOICE_EXPIRED after expiresAt", async () => {
  const invoice = await newInvoice();

  await assert.rejects(list({ invoiceId: invoice.id, ownerId: "999999" }), operationCode("NOT_OWNER"));
  await assert.rejects(list({ invoiceId: "424242", ownerId }), operationCode("NOT_OWNER"));

  const expired = await newInvoice({ expiresAt: new Date(Date.now() - 1000) });

  await assert.rejects(list({ invoiceId: expired.id, ownerId }), operationCode("INVOICE_EXPIRED"));

  const cancelled = await cancelInvoice(await req(), invoice.id);

  assert.equal(cancelled.status, "cancelled");
  await assert.rejects(list({ invoiceId: invoice.id, ownerId }), operationCode("INVOICE_NOT_OPEN"));
  await assert.rejects(cancelInvoice(await req(), invoice.id), paymentCode("INVOICE_NOT_OPEN"));
});

test("method whose payable would be <= 0 is omitted", async () => {
  await resetMethods();
  await createMethod({ title: "Keeps" });
  // -99.99% of 1 IRR rounds to 0 payable at the default step.
  await createMethod({ title: "Free", adjustmentPercent: -99.99 });

  const invoice = await newInvoice({ amount: money(1) });
  const r = await list({ invoiceId: invoice.id, ownerId });

  assert.deepEqual(r.methods.map((m) => m.title), ["Keeps"]);
});

test("malformed items are rejected even when totals cancel out", async () => {
  const line = (id, quantity, amount) => ({ id, title: id, quantity, unitPrice: money(amount) });
  const bad = [
    [line("a", 1, 500), line("b", -1, 500)],
    [line("a", 0, 500), line("b", 1, 0)],
    [line("a", 1.5, 200), line("b", 1, 700)],
    [line("a", 1, 500.5), line("b", 1, 499.5)],
    [line("a", 1, -500), line("b", 1, 1500)],
  ];

  for (const list of bad) await assert.rejects(newInvoice({ amount: money(1000), items: list }), paymentCode("ITEMS_SUM_MISMATCH"));
});

test("fractional unit conversion is a mismatch; other errors are not swallowed", async () => {
  // 15 IRR -> IRT is 1.5, not whole.
  await assert.rejects(
    newInvoice({ amount: money(10, "IRT"), items: [{ id: "a", title: "a", quantity: 1, unitPrice: money(15, "IRR") }] }),
    paymentCode("ITEMS_SUM_MISMATCH"),
  );
  await assert.rejects(
    newInvoice({ amount: money(10), items: [{ id: "a", title: "a", quantity: 1, unitPrice: null }] }),
    (error) => !paymentCode("ITEMS_SUM_MISMATCH")(error),
  );
});

test("listing reads each eligibility method's blob once, for several methods", async () => {
  await resetMethods();

  const a = await createMethod({ title: "A", type: "bnpl-test", sortOrder: 0, credentialsInput: { token: "a" } });
  const b = await createMethod({ title: "B", type: "bnpl-test", sortOrder: 1, credentialsInput: { token: "b" } });
  const invoice = await newInvoice({ amount: money(1000), items });
  const r = await list({ invoiceId: invoice.id, ownerId });

  assert.deepEqual(r.methods.map((m) => m.sealedCredentials), [(await rawMethod(a.id)).sealedCredentials, (await rawMethod(b.id)).sealedCredentials]);
});

test("the owner can be a number or the same number as a string", async () => {
  for (const input of [owner.id, ownerId]) {
    const invoice = await newInvoice({ owner: input });

    assert.equal(invoice.owner, ownerId);
    assert.equal((await payload.findByID({ collection: "payment-invoices", id: invoice.id, depth: 0 })).owner, owner.id);
  }

  // Not the id of anyone here, so Payload names the field instead of storing another owner.
  for (const input of ["abc", "", "NaN", `0${ownerId}`]) {
    await assert.rejects(newInvoice({ owner: input }), (error) => error.name === "ValidationError" && error.data.errors[0].path === "owner", JSON.stringify(input));
  }
});

/** An invoice with a card-to-card attempt that is `created` and a gateway attempt that is `redirected`. */
async function twoPaths() {
  const auth = { headers: { Authorization: `Bearer ${serviceToken}` } };
  const card = await createMethod({ title: "Card", type: "card-to-card", cards: [{ number: "6037992222222222", holderName: "A", bankName: "B", isEnabled: true }] });
  const gateway = await createMethod();
  const invoice = await newInvoice({ amount: money(1000), items });
  const start = async (method) =>
    (await client.payment.startAttempt({ ownerId, invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: `k-${method.id}`, expectedPayable: money(1000) }, auth)).attemptId;
  const cardId = await start(card);
  const gatewayId = await start(gateway);

  await client.payment.attachAuthority({ attemptId: gatewayId, authority: `A-${gatewayId}`, redirect: { method: "GET", url: "https://mock.test/pay" } }, auth);

  return { auth, invoiceId: invoice.id, cardId, gatewayId };
}

const attemptStatus = async (id) => (await payload.findByID({ collection: "payment-attempts", id, depth: 0 })).status;
const invoiceStatus = async (id) => (await payload.findByID({ collection: "payment-invoices", id, depth: 0 })).status;

test("cancelInvoice ends the card-to-card attempts that were not submitted, and only those", async () => {
  const other = await twoPaths();
  const { auth, invoiceId, cardId, gatewayId } = await twoPaths();
  const cancelled = await cancelInvoice(await req(), invoiceId);

  assert.equal(cancelled.status, "cancelled");
  assert.deepEqual(cancelled.items, items);
  assert.equal(await attemptStatus(cardId), "cancelled");
  assert.equal(await attemptStatus(gatewayId), "redirected");
  assert.equal(await attemptStatus(other.cardId), "created");

  await assert.rejects(
    client.payment.submitCardToCard({ attemptId: cardId, ownerId, trackingCode: "T", payerCardLast4: "1234", paidAt: new Date().toISOString() }, auth),
    operationCode("INVALID_TRANSITION"),
  );
  await assert.rejects(cancelInvoice(await req(), invoiceId), paymentCode("INVOICE_NOT_OPEN"));

  // The customer at the provider can still pay. The payment is recorded, and the host is told that it came too late.
  const late = await client.payment.recordVerification({ attemptId: gatewayId, result: { status: "paid", verifiedAmount: money(1000) } }, auth);

  assert.deepEqual(late, { attemptStatus: "paid", invoiceStatus: "cancelled", invoiceId, late: true });
});

test("cancelInvoice joins the transaction of the host, so a failure there takes both changes back", async () => {
  const { invoiceId, cardId } = await twoPaths();
  const hostReq = await req();

  await initTransaction(hostReq);
  await cancelInvoice(hostReq, invoiceId);
  await killTransaction(hostReq);

  assert.equal(await invoiceStatus(invoiceId), "open");
  assert.equal(await attemptStatus(cardId), "created");
});
