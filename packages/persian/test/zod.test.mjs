import assert from "node:assert/strict";
import { test } from "node:test";

import { CARD_ERROR_MESSAGES_FA } from "../dist/bank/index.js";
import {
  LANDLINE_ERROR_MESSAGES_FA,
  LEGAL_ID_ERROR_MESSAGES_FA,
  NATIONAL_CODE_ERROR_MESSAGES_FA,
  POSTAL_CODE_ERROR_MESSAGES_FA,
} from "../dist/identity/index.js";
import {
  cardNumberSchema,
  iranLandlineSchema,
  iranMobileSchema,
  jalaliDateSchema,
  legalIdSchema,
  moneySchema,
  nationalCodeSchema,
  postalCodeSchema,
  shebaSchema,
} from "../dist/zod/index.js";

test("zod schemas normalize and report Persian messages", () => {
  assert.equal(iranMobileSchema().parse("+989123456789"), "09123456789");
  assert.equal(
    iranMobileSchema({ format: "e164" }).parse("09123456789"),
    "+989123456789",
  );
  const bad = nationalCodeSchema().safeParse("1111111111");
  assert.equal(bad.success, false);
  assert.equal(
    bad.error.issues[0].message,
    NATIONAL_CODE_ERROR_MESSAGES_FA.repeated_digits,
  );
  assert.equal(
    shebaSchema({ message: "x" }).safeParse("IR12").error.issues[0].message,
    "x",
  );
  assert.equal(
    jalaliDateSchema().parse("1404/07/02").toISOString(),
    "2025-09-24T08:30:00.000Z",
  );
  assert.deepEqual(moneySchema("IRT").parse(1500), {
    amount: 1500,
    unit: "IRT",
  });
  assert.equal(moneySchema("IRT").safeParse(-1).success, false);
});

test("jalali schema requires four-digit year", () => { assert.equal(jalaliDateSchema().safeParse("123/01/01").success, false); });

test("landline, legal id, postal code and card schemas use their validators", () => {
  assert.equal(iranLandlineSchema().parse("(021) 88888888"), "02188888888");
  assert.equal(legalIdSchema().parse("10320894878"), "10320894878");
  assert.equal(postalCodeSchema().parse("1991913541"), "1991913541");
  assert.equal(cardNumberSchema().parse("6037991234567893"), "6037991234567893");
  for (const [schema, text, message] of [
    [iranLandlineSchema(), "09123456789", LANDLINE_ERROR_MESSAGES_FA.invalid],
    [
      legalIdSchema(),
      "10320894877",
      LEGAL_ID_ERROR_MESSAGES_FA.invalid_checksum,
    ],
    [postalCodeSchema(), "123", POSTAL_CODE_ERROR_MESSAGES_FA.invalid_format],
    [
      cardNumberSchema(),
      "6037991234567890",
      CARD_ERROR_MESSAGES_FA.invalid_checksum,
    ],
  ]) {
    const result = schema.safeParse(text);
    assert.equal(result.success, false, text);
    assert.equal(result.error.issues[0].message, message, text);
  }
});
