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

test("instanceof works on a duck-typed error from another bundle copy", () => {
  const foreign = Object.assign(new Error("x"), { name: "SealError", code: "SEAL_INVALID" });
  assert.ok(foreign instanceof SealError);
  assert.ok(isSealError(foreign));
  assert.ok(!(Object.assign(new Error("x"), { name: "SealError", code: "NOPE" }) instanceof SealError));
  assert.ok(!isSealError({ name: "SealError", code: "SEAL_INVALID" }));
});

test("cause is kept when given", () => {
  const cause = new Error("inner");
  assert.equal(new SealError("SEAL_INVALID", { cause }).cause, cause);
});
