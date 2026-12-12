import assert from "node:assert/strict";
import test from "node:test";
import { PaymentError, isPaymentError } from "../../dist/index.js";

test("PaymentError carries code and Persian message", () => {
  const e = new PaymentError("PRICE_CHANGED");
  assert.equal(e.code, "PRICE_CHANGED");
  assert.ok(e.messageFa.length > 0);
  assert.equal(isPaymentError(e), true);
  assert.equal(isPaymentError(new Error("x")), false);
});
