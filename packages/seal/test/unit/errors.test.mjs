import assert from "node:assert/strict";
import test from "node:test";

import { isSealError, SealError, sealErrorCodes } from "../../dist/index.js";

test("codes are the four documented codes", () => {
  assert.deepEqual([...sealErrorCodes].sort(), ["SEAL_INVALID", "SEAL_KEY_INVALID", "SEAL_KEY_UNKNOWN", "SEAL_PURPOSE_MISMATCH"]);
});

test("SealError carries code, name and a fixed message", () => {
  const error = new SealError("SEAL_KEY_UNKNOWN");
  assert.equal(error.name, "SealError");
  assert.equal(error.code, "SEAL_KEY_UNKNOWN");
  assert.equal(typeof error.message, "string");
  assert.ok(error instanceof Error);
  assert.ok(isSealError(error));
});

test("instanceof works on a branded error from another bundle copy", () => {
  const otherCopy = Object.assign(new Error("x"), { name: "SealError", code: "SEAL_INVALID" });
  Object.defineProperty(otherCopy, Symbol.for("@nexload-sdk/seal/SealError"), { value: true });
  assert.ok(otherCopy instanceof SealError);
  assert.ok(isSealError(otherCopy));
});

test("an unbranded look-alike is not a SealError", () => {
  const lookAlike = Object.assign(new Error("x"), { name: "SealError", code: "SEAL_INVALID" });
  assert.ok(!(lookAlike instanceof SealError));
  assert.ok(!isSealError(lookAlike));
  assert.ok(!isSealError({ name: "SealError", code: "SEAL_INVALID" }));
});

test("cause is kept when given", () => {
  const cause = new Error("inner");
  assert.equal(new SealError("SEAL_INVALID", { cause }).cause, cause);
});

test("a subclass accepts only its own errors", () => {
  class OwnError extends SealError {
    name = "OwnError";
  }
  const own = new OwnError("SEAL_INVALID");
  assert.ok(!(new SealError("SEAL_INVALID") instanceof OwnError));
  assert.ok(own instanceof OwnError);
  assert.ok(own instanceof SealError);
  assert.ok(isSealError(own));
});
