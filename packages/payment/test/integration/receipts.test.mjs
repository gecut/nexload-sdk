import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createInvoice } from "../../dist/payload/index.js";

import { createPaymentTestPayload } from "./fixture.mjs";
import { money, operationCode, setup } from "./verify-helpers.mjs";

// The database counts its ids. The customers and the receipts of this host have their own text ids.

const id = { name: "id", type: "text", required: true };
const uploadDir = await mkdtemp(path.join(tmpdir(), "payment-receipts-"));
const h = await setup({
  collections: [{ slug: "customers", fields: [id] }],
  // Added by a plugin that stands before paymentPlugin.
  plugins: [(config) => ({ ...config, collections: [...config.collections, { slug: "receipts", upload: { staticDir: uploadDir }, fields: [id] }] })],
  pluginOptions: { ownerCollection: "customers", receiptUploadCollection: "receipts" },
});

test.after(async () => {
  await h.destroy();
  await rm(uploadDir, { recursive: true, force: true });
});

const auth = { headers: { Authorization: `Bearer ${h.serviceToken}` } };
const amount = money(1_000_000);
const method = await h.payload.create({
  collection: "payment-methods",
  data: { type: "card-to-card", title: "Card", isEnabled: true, mode: "live", cards: [{ number: "6037992222222222", holderName: "A", bankName: "B", isEnabled: true }] },
});
let seq = 0;

const customer = async (value) => (await h.payload.create({ collection: "customers", data: { id: value } })).id;
const upload = (value) =>
  h.payload.create({ collection: "receipts", data: { id: value }, file: { data: Buffer.from(value), mimetype: "text/plain", name: `${value}.txt`, size: value.length } });

/** Submits a card-to-card payment of `ownerId` with a receipt. */
async function submitWith(ownerId, receiptId) {
  seq += 1;

  const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: `r-${seq}` }, owner: ownerId, amount });
  const { attemptId } = await h.client.payment.startAttempt(
    { ownerId, invoiceId: invoice.id, methodId: String(method.id), idempotencyKey: `r-${seq}`, expectedPayable: amount },
    auth,
  );

  return {
    attemptId,
    result: h.client.payment.submitCardToCard(
      { attemptId, ownerId, trackingCode: `T-${seq}`, payerCardLast4: "1234", paidAt: new Date().toISOString(), receiptId },
      auth,
    ),
  };
}

test("an owner with a text id is stored as text, also when the text is a number", async () => {
  for (const owner of ["cus_a", "42"]) {
    await customer(owner);

    const invoice = await createInvoice(await h.req(), { ref: { type: "order", id: owner }, owner, amount });

    assert.equal(invoice.owner, owner);
    assert.equal((await h.getInvoice(invoice.id)).owner, owner);
  }
});

test("a receipt with a text id is claimed and linked", async () => {
  const ownerId = await customer("cus_b");

  for (const receiptId of ["rcp_1", "7"]) {
    await upload(receiptId);

    const { attemptId, result } = await submitWith(ownerId, receiptId);

    assert.deepEqual(await result, { status: "awaiting-review" });
    assert.equal((await h.getAttempt(attemptId)).receipt, receiptId);
    assert.equal((await h.payload.findByID({ collection: "receipts", id: receiptId, depth: 0 })).paymentOwner, ownerId);
  }

  const { attemptId, result } = await submitWith(ownerId, "rcp_missing");

  await assert.rejects(result, operationCode("INVALID_TRANSITION"));
  assert.equal((await h.getAttempt(attemptId)).status, "created");
});

test("a receipt collection that a plugin before paymentPlugin adds is guarded", async () => {
  const { config } = h.payload.collections.receipts;

  assert.ok(config.fields.some((field) => field.name === "paymentOwner"));

  const stranger = { id: "cus_c", collection: "customers" };

  await customer("cus_c");
  await assert.rejects(h.payload.findByID({ collection: "receipts", id: "rcp_1", overrideAccess: false, user: stranger }), (error) => error.status === 404);
});

test("a receipt collection that does not exist fails the build of the config", async () => {
  await assert.rejects(
    createPaymentTestPayload({ dir: uploadDir, pluginOptions: { receiptUploadCollection: "receipts" } }),
    new TypeError('paymentPlugin: receiptUploadCollection "receipts" is not a collection. Add it before paymentPlugin.'),
  );
});
