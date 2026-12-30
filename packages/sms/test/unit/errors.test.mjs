import assert from "node:assert/strict";
import test from "node:test";

import { isHeldRetryCode, isSmsError, isSmsErrorCode, SmsError, smsErrorMessagesFa } from "../../dist/index.js";

const CODES = [
  "INVALID_CREDENTIALS", "SEAL_INVALID", "SEAL_KEY_UNKNOWN", "NO_ACTIVE_PROVIDER", "PROVIDER_UNMAPPED", "PROVIDER_ERROR",
  "PROVIDER_TIMEOUT", "INVALID_RECEPTOR", "INVALID_TOKENS", "TEMPLATE_UNKNOWN", "MESSAGE_NOT_FOUND", "INVALID_TRANSITION",
  "PROVIDER_ACCOUNT", "CLAIM_LIMIT", "TEMPLATE_NOT_DEPLOYED", "EXPIRED",
];

test("every code has a Persian message", () => {
  assert.deepEqual(Object.keys(smsErrorMessagesFa).sort(), [...CODES].sort());
  for (const code of CODES) assert.ok(smsErrorMessagesFa[code].length > 0);
});

test("EXPIRED has its Persian message and is not a held code", () => {
  assert.equal(smsErrorMessagesFa.EXPIRED, "پیامک منقضی شد و ارسال نشد.");
  assert.equal(isHeldRetryCode("EXPIRED"), false);
});

test("isHeldRetryCode marks provider setup problems only", () => {
  for (const code of ["PROVIDER_ACCOUNT", "TEMPLATE_NOT_DEPLOYED", "PROVIDER_UNMAPPED", "INVALID_CREDENTIALS", "SEAL_INVALID", "SEAL_KEY_UNKNOWN"]) assert.equal(isHeldRetryCode(code), true, code);
  for (const code of ["PROVIDER_ERROR", "PROVIDER_TIMEOUT", "INVALID_TOKENS", "TEMPLATE_UNKNOWN", "x"]) assert.equal(isHeldRetryCode(code), false, code);
});

test("SmsError carries code, Persian message and details", () => {
  const error = new SmsError("PROVIDER_UNMAPPED", { type: "kavenegar", templates: ["otp"] });

  assert.equal(error.name, "SmsError");
  assert.equal(error.code, "PROVIDER_UNMAPPED");
  assert.equal(error.message, "PROVIDER_UNMAPPED");
  assert.equal(error.messageFa, smsErrorMessagesFa.PROVIDER_UNMAPPED);
  assert.deepEqual(error.details, { type: "kavenegar", templates: ["otp"] });
  assert.equal(isSmsError(error), true);
  assert.equal(error instanceof SmsError, true);
});

test("look-alikes are not SmsErrors", () => {
  const fake = Object.assign(new Error("x"), { name: "SmsError", code: "NOT_A_CODE" });

  assert.equal(isSmsError(fake), false);
  assert.equal(fake instanceof SmsError, false);
  assert.equal({ name: "SmsError", code: "PROVIDER_ERROR" } instanceof SmsError, false);
});

test("the name and a known code do not make an SmsError", () => {
  const named = Object.assign(new Error("x"), { name: "SmsError", code: "PROVIDER_ERROR" });

  assert.equal(isSmsError(named), false);
  assert.equal(named instanceof SmsError, false);
});

test("an error branded by another copy of the package is an SmsError", () => {
  const branded = (code) => Object.defineProperty(Object.assign(new Error("x"), { code }), Symbol.for("@nexload-sdk/sms/SmsError"), { value: true });

  assert.equal(isSmsError(branded("PROVIDER_ERROR")), true);
  assert.equal(branded("PROVIDER_ERROR") instanceof SmsError, true);
  assert.equal(isSmsError(branded("NOT_A_CODE")), false);
});

test("a subclass accepts only its own errors", () => {
  class OwnError extends SmsError {
    name = "OwnError";
  }
  const own = new OwnError("PROVIDER_ERROR");

  assert.equal(new SmsError("PROVIDER_ERROR") instanceof OwnError, false);
  assert.equal(own instanceof OwnError, true);
  assert.equal(own instanceof SmsError, true);
  assert.equal(isSmsError(own), true);
});

test("the brand does not show up in a serialized error", () => {
  assert.deepEqual(Object.getOwnPropertySymbols(Object.assign({}, new SmsError("PROVIDER_ERROR"))), []);
});

test("isSmsErrorCode", () => {
  assert.equal(isSmsErrorCode("INVALID_RECEPTOR"), true);
  assert.equal(isSmsErrorCode("kavenegar-411"), false);
});
