import assert from "node:assert/strict";
import test from "node:test";
import { PaymentError, isPaymentError, paymentErrorMessagesFa } from "../../dist/index.js";

test("PaymentError carries code and Persian message", () => {
  const e = new PaymentError("PRICE_CHANGED");
  assert.equal(e.code, "PRICE_CHANGED");
  assert.ok(e.messageFa.length > 0);
  assert.equal(isPaymentError(e), true);
  assert.equal(isPaymentError(new Error("x")), false);
});

test("every payment error code has a Persian message", () => {
  assert.match(new PaymentError("VERIFICATION_IN_PROGRESS").messageFa ?? "", /\S/);
  for (const [code, message] of Object.entries(paymentErrorMessagesFa)) assert.match(message, /[\u0600-\u06FF]/, code);
});

test("a PaymentError thrown by the ./server entry is instanceof the root entry's PaymentError", async () => {
  const { generateKeyPairSync } = await import("node:crypto");
  const { createPaymentServer } = await import("../../dist/server/index.js");
  const { createTestLogger } = await import("@nexload-sdk/logger/testing");
  const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  // A defined operation error: the server entry translates it to its own bundled PaymentError.
  const defined = Object.assign(new Error("PRICE_CHANGED"), { defined: true, code: "PRICE_CHANGED" });
  const server = createPaymentServer({
    cms: { payment: { startAttempt: async () => { throw defined; } } },
    logger: createTestLogger().logger,
    sealPrivateKeys: [keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [],
  });
  const thrown = await server
    .start({ invoiceId: "1", methodId: "1", ownerId: "1", idempotencyKey: "k", expectedPayable: { amount: 1, unit: "IRR" } })
    .catch((error) => error);

  assert.equal(thrown.name, "PaymentError");
  assert.equal(thrown.code, "PRICE_CHANGED");
  assert.equal(thrown instanceof PaymentError, true);
  assert.equal(isPaymentError(thrown), true);
});

test("an error named PaymentError with an unknown code is not a PaymentError", () => {
  const fake = Object.assign(new Error("x"), { name: "PaymentError", code: "NOT_A_CODE" });

  assert.equal(isPaymentError(fake), false);
  assert.equal(fake instanceof PaymentError, false);
  assert.equal({ name: "PaymentError", code: "PRICE_CHANGED" } instanceof PaymentError, false);
  assert.equal(new Error("x") instanceof PaymentError, false);
});

test("a subclass accepts only its own errors", () => {
  class OwnError extends PaymentError {}
  const own = new OwnError("PRICE_CHANGED");

  assert.equal(new PaymentError("PRICE_CHANGED") instanceof OwnError, false);
  assert.equal(own instanceof OwnError, true);
  assert.equal(own instanceof PaymentError, true);
  assert.equal(isPaymentError(own), true);
});
