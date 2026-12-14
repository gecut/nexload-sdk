import assert from "node:assert/strict";
import test from "node:test";

import { maskReceptor, normalizeReceptor } from "../../dist/index.js";

test("normalizeReceptor accepts Iranian mobiles in every common form", () => {
  for (const input of ["09121234567", "+989121234567", "00989121234567", "989121234567", "9121234567", "۰۹۱۲۱۲۳۴۵۶۷", " 0912 123 4567 "]) {
    assert.equal(normalizeReceptor(input), "09121234567", input);
  }
});

test("normalizeReceptor rejects anything else", () => {
  for (const input of ["", "0212345678", "0912123456", "abc", null, undefined, 9121234567, {}]) {
    assert.equal(normalizeReceptor(input), null, String(input));
  }
});

test("maskReceptor keeps the first 4 and last 4 digits", () => {
  assert.equal(maskReceptor("09121234567"), "0912***4567");
  assert.equal(maskReceptor("123"), "***");
});
