import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isValidIranLandline,
  isValidLegalId,
  isValidNationalCode,
  isValidPostalCode,
  normalizeIranLandline,
  normalizeLegalId,
  normalizeNationalCode,
  normalizePostalCode,
  validateIranLandline,
  validateLegalId,
  validateNationalCode,
  validatePostalCode,
} from "../dist/identity/index.js";

test("national code", () => {
  assert.equal(normalizeNationalCode("۰۴۹۹-۳۷۰-۸۹۹"), "0499370899");
  assert.equal(normalizeNationalCode(84575948), "0084575948");
  assert.equal(isValidNationalCode("0013542419"), true);
  assert.deepEqual(validateNationalCode("1111111111"), {
    ok: false,
    reason: "repeated_digits",
  });
  assert.deepEqual(validateNationalCode("0499370898"), {
    ok: false,
    reason: "invalid_checksum",
  });
  assert.deepEqual(validateNationalCode("12345"), {
    ok: false,
    reason: "invalid_format",
  });
  assert.deepEqual(validateNationalCode(null), { ok: false, reason: "empty" });
  assert.equal(normalizeNationalCode("‏0499370899 "), "0499370899");
});
test("legal id", () => {
  assert.equal(isValidLegalId("10320894878"), true);
  assert.equal(isValidLegalId("14007650912"), true);
  assert.deepEqual(validateLegalId("10320894877"), {
    ok: false,
    reason: "invalid_checksum",
  });
  assert.deepEqual(validateLegalId("1032089487"), {
    ok: false,
    reason: "invalid_format",
  });
});
test("postal code", () => {
  assert.equal(normalizePostalCode("۱۹۹۱۹-۱۳۵۴۱"), "1991913541");
  assert.deepEqual(validatePostalCode("0000000000"), {
    ok: false,
    reason: "repeated_digits",
  });
  assert.deepEqual(validatePostalCode("123"), {
    ok: false,
    reason: "invalid_format",
  });
});
test("landline", () => {
  assert.equal(normalizeIranLandline("021-88776655"), "02188776655");
  assert.equal(normalizeIranLandline("+982188776655"), "02188776655");
  assert.equal(normalizeIranLandline("09123456789"), null);
});
test("landline accepts the written forms that a mobile accepts", () => {
  for (const text of [
    "(021) 88888888",
    "021.8888.8888",
    "982188888888",
    "+98 (21) 8888-8888",
    "0098 21 88888888",
    "(۰۲۱) ۸۸۸۸۸۸۸۸",
    "\u200e02188888888",
  ])
    assert.equal(normalizeIranLandline(text), "02188888888", text);
  for (const text of [
    "(0912) 345 6789",
    "989123456789",
    "9821888888",
    "2188888888",
  ])
    assert.equal(normalizeIranLandline(text), null, text);
  assert.deepEqual(validateIranLandline("()"), {
    ok: false,
    reason: "invalid",
  });
  assert.deepEqual(validateIranLandline(" "), { ok: false, reason: "empty" });
});
test("identifiers still refuse brackets and dots", () => {
  assert.deepEqual(validateNationalCode("(049)9370899"), {
    ok: false,
    reason: "invalid_format",
  });
  assert.deepEqual(validateLegalId("1032089487.8"), {
    ok: false,
    reason: "invalid_format",
  });
  assert.deepEqual(validatePostalCode("(19919)13541"), {
    ok: false,
    reason: "invalid_format",
  });
});
test("the short forms agree with their validators", () => {
  assert.equal(normalizeLegalId("۱۰۳۲۰۸۹۴۸۷۸"), "10320894878");
  assert.equal(normalizeLegalId("10320894877"), null);
  assert.equal(isValidPostalCode("19919-13541"), true);
  assert.equal(isValidPostalCode("0000000000"), false);
  assert.equal(isValidIranLandline("(021) 8877 6655"), true);
  assert.equal(isValidIranLandline("09123456789"), false);
});
