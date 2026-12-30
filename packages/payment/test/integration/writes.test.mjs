import assert from "node:assert/strict";
import test from "node:test";

import { mockDescriptor } from "../../dist/index.js";
import { createInvoice, markDelivered } from "../../dist/payload/index.js";

import { money, paid, setup } from "./verify-helpers.mjs";

// What the engine writes for a move of an invoice: the changed columns, and nothing in other tables.

const statements = [];
const deliver = { ...mockDescriptor, type: "mock-deliver", capabilities: { ...mockDescriptor.capabilities, deliver: true, update: true, cancel: true } };
const h = await setup({ methodTypes: [mockDescriptor, deliver], onQuery: (query) => void statements.push(query) });

test.after(() => h.destroy());

const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const ownerId = String(h.owner.id);
const items = Array.from({ length: 50 }, (_, index) => ({ id: `item-${index}`, title: `Item ${index}`, quantity: 1, unitPrice: money(20_000) }));
const amount = money(1_000_000);

/** The statements that `work` ran. */
async function statementsOf(work) {
  statements.length = 0;
  await work();

  return [...statements];
}

const itemWrites = (queries) => queries.filter((query) => /^\s*(insert into|update|delete from)\s+\S*payment_invoices_items\b/i.test(query));
const lockQueries = (queries) => queries.filter((query) => query.includes("payload_locked_documents"));

/** Runs `work` and checks that it wrote no item row and that the items of the invoice are the same as before. */
async function keepsItems(invoiceId, status, work) {
  const before = (await h.getInvoice(invoiceId)).items;
  const queries = await statementsOf(work);
  const after = await h.getInvoice(invoiceId);

  assert.equal(before.length, items.length);
  assert.ok(queries.length > 0, "the logger sees the statements");
  assert.deepEqual(itemWrites(queries), []);
  assert.deepEqual(after.items, before);
  assert.equal(after.status, status);
}

/** An invoice of 50 items with a card-to-card submission under review. */
async function submitted() {
  const method = await h.payload.create({
    collection: "payment-methods",
    data: { type: "card-to-card", title: "Card", isEnabled: true, mode: "live", cards: [{ number: "6037992222222222", holderName: "A", bankName: "B", isEnabled: true }] },
  });
  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: "card" }, owner: h.owner.id, amount, items });
  const { attemptId } = await h.client.payment.startAttempt(
    { ownerId, invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: "card", expectedPayable: amount },
    auth,
  );

  await keepsItems(invoice.id, "awaiting-review", () =>
    h.client.payment.submitCardToCard({ attemptId, ownerId, trackingCode: "T-1", payerCardLast4: "1234", paidAt: new Date().toISOString() }, auth),
  );

  return { invoiceId: invoice.id, attemptId };
}

test("paid, delivered and refunded: the item rows of the invoice are never written", async () => {
  const { attemptId, invoiceId } = await h.verifying({ type: "mock-deliver", items, providerRef: { requiresDelivery: true } });

  await keepsItems(invoiceId, "paid", () => h.record(attemptId, paid()));
  await keepsItems(invoiceId, "paid", async () => {
    const invoice = await markDelivered(await h.req(), invoiceId, { deliveredAt: new Date(), invoiceNumber: "INV-1", products: ["A"] });

    assert.deepEqual(invoice.items, items);
  });
  assert.equal((await h.getInvoice(invoiceId)).delivery.status, "queued");

  await keepsItems(invoiceId, "partially-refunded", async () => {
    const refund = await h.adminPost("payment-invoices", "refund", invoiceId, h.admin, { baseAmount: money(20_000), reason: "r", mode: "manual" });

    assert.equal(refund.status, 200);
  });
});

test("submitted and approved: the item rows of the invoice are never written", async () => {
  const { attemptId, invoiceId } = await submitted();

  await keepsItems(invoiceId, "paid", async () => {
    assert.equal((await h.adminPost("payment-attempts", "approve", attemptId, h.admin)).status, 200);
  });
});

test("a gateway payment from start to paid runs no statement for document locks", async () => {
  // The method is one that a person can edit, so it keeps its lock and is created first.
  const { methodId } = await h.created();
  const queries = await statementsOf(async () => {
    const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: "locks" }, owner: h.owner.id, amount });
    const { attemptId } = await h.client.payment.startAttempt({ ownerId, invoiceId: invoice.id, methodId, idempotencyKey: "locks", expectedPayable: amount }, auth);

    await h.attach(attemptId);
    await h.begin(attemptId);
    assert.equal((await h.record(attemptId, paid())).invoiceStatus, "paid");
  });

  assert.ok(queries.length > 0);
  assert.deepEqual(lockQueries(queries), []);
});

test("only the collection that a person edits has document locks", () => {
  const locks = (slug) => h.payload.collections[slug].config.lockDocuments;

  for (const name of ["invoices", "attempts", "verifications", "refunds", "tasks", "events"]) assert.equal(locks(`payment-${name}`), false, name);
  assert.notEqual(locks("payment-methods"), false);
});

test("a hook that the host adds to an invoice still runs when it is paid", async () => {
  const { attemptId, invoiceId } = await h.verifying({ items });
  const { hooks } = h.payload.collections["payment-invoices"].config;
  const seen = [];
  const hook = ({ doc }) => void seen.push([String(doc.id), doc.status, doc.items.length]);

  hooks.afterChange = [...(hooks.afterChange ?? []), hook];

  try {
    await h.record(attemptId, paid());
  } finally {
    hooks.afterChange = hooks.afterChange.filter((candidate) => candidate !== hook);
  }

  assert.deepEqual(seen, [[invoiceId, "paid", items.length]]);
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
});
