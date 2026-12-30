import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createPaymentServer } from "../../dist/server/index.js";
import { mockAdapter } from "../../dist/server/adapters/index.js";

import { createInvoice } from "../../dist/payload/index.js";

import { createServiceClient } from "./fixture.mjs";
import { money, setup } from "./verify-helpers.mjs";

// A method with a negative adjustment, from the list to the closing refund, through the real client and CMS.
// The rounding step is one rial, which is less than one unit of an invoice in toman.
const CALLBACK_URL = "https://api.example.test/payment/callback";
const h = await setup({ pluginOptions: { roundingStep: money(1, "IRR") } });

test.after(() => h.destroy());

const ownerId = String(h.owner.id);
const server = createPaymentServer({
  cms: createServiceClient(h.payload, h.serviceToken),
  sealPrivateKeys: [h.keys.privateKey],
  callbackUrl: CALLBACK_URL,
  resultUrl: "https://shop.example.test/payment/result",
  adapters: [mockAdapter()],
  logger: createTestLogger({ level: "debug" }).logger,
});

const createMethod = (title, adjustmentPercent, sortOrder) =>
  h.payload.create({
    collection: "payment-methods",
    data: { type: "mock", title, isEnabled: true, mode: "sandbox", credentialsInput: { merchant: "m-1" }, adjustmentPercent, sortOrder },
  });

const discounted = await createMethod("Discount", -5, 1);

await createMethod("Plain", 0, 2);
await createMethod("Almost free", -99.99, 3);

let seq = 0;

async function newInvoice(amount) {
  seq += 1;

  return createInvoice(await h.req(), { ref: { type: "order", id: `d-${seq}` }, owner: h.owner.id, amount });
}

const events = (invoiceId, name) => h.find("payment-events", { and: [{ invoice: { equals: invoiceId } }, { name: { equals: name } }] });
const refund = (invoiceId, base) => h.adminPost("payment-invoices", "refund", invoiceId, h.admin, { baseAmount: money(base), reason: "Returned goods", mode: "manual" });

/** The list as `[title, percent, adjustment, payable]` rows. */
async function listed(invoice) {
  const { methods } = await server.listMethods({ invoiceId: invoice.id, ownerId });

  for (const method of methods) assert.deepEqual([method.adjustment.amount.unit, method.payable.unit], [invoice.amount.unit, invoice.amount.unit]);

  return methods.map((method) => [method.title, method.adjustment.percent, method.adjustment.amount.amount, method.payable.amount]);
}

test("a discount method is listed with its negative adjustment beside the others", async () => {
  assert.deepEqual(await listed(await newInvoice(money(1_000_000))), [
    ["Discount", -5, -50_000, 950_000],
    ["Plain", 0, 0, 1_000_000],
    ["Almost free", -99.99, -999_900, 100],
  ]);
});

test("a rounding step below one unit of the invoice lists every method", async () => {
  assert.deepEqual(await listed(await newInvoice(money(100_000, "IRT"))), [
    ["Discount", -5, -5_000, 95_000],
    ["Plain", 0, 0, 100_000],
    ["Almost free", -99.99, -99_990, 10],
  ]);
});

test("a method whose payable rounds to zero is left out and the others stay", async () => {
  assert.deepEqual(await listed(await newInvoice(money(4_000))), [
    ["Discount", -5, -200, 3_800],
    ["Plain", 0, 0, 4_000],
  ]);
});

test("a discounted payment is charged, paid and refunded by its reduced amount", async () => {
  const invoice = await newInvoice(money(1_000_000));
  const input = { invoiceId: invoice.id, methodId: String(discounted.id), ownerId, idempotencyKey: "discount" };

  // The amount before the discount is not what the customer was shown.
  await assert.rejects(server.start({ ...input, idempotencyKey: "full-price", expectedPayable: money(1_000_000) }), { code: "PRICE_CHANGED" });

  const { attemptId } = await server.start({ ...input, expectedPayable: money(950_000) });
  const response = await server.handleCallback(attemptId, new Request(`${CALLBACK_URL}/${attemptId}?status=success&authority=mock-${attemptId}`));

  assert.equal(new URL(response.headers.get("Location")).searchParams.get("status"), "paid");

  const attempt = await h.getAttempt(attemptId);
  const paid = await h.getInvoice(invoice.id);

  assert.equal(attempt.status, "paid");
  assert.deepEqual([attempt.baseAmount, attempt.adjustmentAmount, attempt.payableAmount], [money(1_000_000), money(-50_000), money(950_000)]);
  assert.equal(paid.status, "paid");
  assert.deepEqual(paid.paidAmount, money(950_000));

  const paidEvents = await events(invoice.id, "onInvoicePaid");

  assert.equal(paidEvents.length, 1);
  assert.deepEqual(paidEvents[0].payload.amount, money(950_000));

  const partial = await refund(invoice.id, 400_000);

  assert.equal(partial.status, 200, JSON.stringify(partial.body));
  assert.deepEqual([partial.body.amount, partial.body.invoiceStatus], [money(380_000), "partially-refunded"]);

  const closing = await refund(invoice.id, 600_000);

  assert.equal(closing.status, 200, JSON.stringify(closing.body));
  assert.deepEqual([closing.body.amount, closing.body.invoiceStatus], [money(570_000), "refunded"]);
  assert.deepEqual((await h.getInvoice(invoice.id)).refundedAmount, money(950_000));
});
