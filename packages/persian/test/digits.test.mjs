import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatNumber,
  normalizeNumberText,
  parseNumber,
  toEnglishDigits,
  toPersianDigits,
} from "../dist/digits/index.js";

test("toEnglishDigits converts Persian and Arabic-Indic digits only", () => {
  assert.equal(
    toEnglishDigits("۰۱۲۳۴۵۶۷۸۹ ٠١٢٣٤٥٦٧٨٩ abc"),
    "0123456789 0123456789 abc",
  );
});
test("toPersianDigits accepts numbers", () => {
  assert.equal(toPersianDigits(1404), "۱۴۰۴");
  assert.equal(toPersianDigits("a-12"), "a-۱۲");
});
test("parseNumber accepts Persian grouping and decimal", () => {
  assert.equal(parseNumber("۱۲۳٬۴۵۶"), 123456);
  assert.equal(parseNumber(" 1,234.5 "), 1234.5);
  assert.equal(parseNumber("۱۲٫۵"), 12.5);
  assert.equal(parseNumber("-۴۲"), -42);
  assert.equal(parseNumber("12 345"), 12345);
});
test("parseNumber rejects junk", () => {
  for (const bad of [
    "",
    "  ",
    "abc",
    "1e21",
    "--5",
    "1.2.3",
    "۱۲a",
    null,
    undefined,
    "Infinity",
  ])
    assert.equal(parseNumber(bad), null, String(bad));
});
test("parseNumber rejects grouping separators within the fractional part", () => {
  for (const value of ["1.0,1", "۱٫۰٬۱", "1.0 1"]) assert.equal(parseNumber(value), null, value);
});
test("formatNumber is deterministic", () => {
  assert.equal(formatNumber(1234567), "۱٬۲۳۴٬۵۶۷");
  assert.equal(formatNumber(1234567, { digits: "latin" }), "1,234,567");
  assert.equal(formatNumber(1234.5, { fractionDigits: 2 }), "۱٬۲۳۴٫۵۰");
  assert.equal(formatNumber(-1000, { grouping: false }), "\u200e\u2212۱۰۰۰");
  assert.equal(formatNumber(0.25), "۰٫۲۵");
  for (const value of [NaN, Infinity, -Infinity, 1e21, -1e21, "bad", null, undefined]) assert.throws(() => formatNumber(value), RangeError);
  assert.equal(formatNumber(1e-21, { digits: "latin" }), "0.000000000000000000001");
  assert.equal(formatNumber(0.0000001, { digits: "latin" }), "0.0000001");
  assert.equal(formatNumber(2 ** 53 + 2, { digits: "latin" }), "9,007,199,254,740,994");
});
test("rejects unsafe integer text", () => {
  assert.equal(parseNumber("۱۲۳۴۵۶۷۸۹۰۱۲۳۴۵۶۷۸۹"), null);
});
test("parseNumber accepts separators only between groups of three", () => {
  for (const [text, value] of [
    ["1,234,567", 1234567],
    ["1,234.5", 1234.5],
    ["1 234 567", 1234567],
    ["1\u00a0234", 1234],
    ["1,234 567", 1234567],
    ["-1,234", -1234],
    ["00012", 12],
    ["0.125", 0.125],
  ])
    assert.equal(parseNumber(text), value, text);
  for (const text of [
    "125,5",
    "125,0000",
    "1,2,3",
    "1 2 3",
    "12,34",
    "1234,567",
    "1,234,56",
    "1,234,56.5",
    "1,234567",
    "0,125",
    "1,",
    ",123",
    "1,,234",
    "1  234",
    "1,.5",
    "1.234,5",
    "1.234,567",
  ])
    assert.equal(parseNumber(text), null, text);
});
test("a line break or a tab does not join two numbers", () => {
  for (const text of ["125\n300", "125\r300", "125\t300", "125\u2028300", "1,234\n567"])
    assert.equal(parseNumber(text), null, JSON.stringify(text));
  for (const text of ["125 300", "125\u00a0300", "125\u2009300", "125\u202f300", "\t125 300\n"])
    assert.equal(parseNumber(text), 125300, JSON.stringify(text));
});
test("an unfinished group is never read as another number", () => {
  const typed = [..."125,000"].map((_, i) => parseNumber("125,000".slice(0, i + 1)));

  assert.deepEqual(typed, [1, 12, 125, null, null, null, 125000]);
});
test("parseNumber reads the Persian comma, the minus signs and text with invisible marks", () => {
  assert.equal(parseNumber("۱۲۵،۰۰۰"), 125000);
  for (const text of ["\u22125", "\u20135", "-5", "- 5", "\u200e\u2212۵", "\u200f-\u200e۵", "\u2066\u2212۵\u2069"])
    assert.equal(parseNumber(text), -5, text);
  for (const text of ["\u2212", "\u2212\u22125", "5-", "+5"])
    assert.equal(parseNumber(text), null, text);
});
test("normalizeNumberText keeps the written digits", () => {
  assert.equal(normalizeNumberText("\u200e\u2212۱٬۲۳۴٫۵۰"), "-1234.50");
  assert.equal(normalizeNumberText("9007199254740993"), "9007199254740993");
  assert.equal(normalizeNumberText("٠٠١٢"), "0012");
  assert.equal(normalizeNumberText(12.5), "12.5");
  for (const input of ["", "125,5", "5.", ".5", "1.2.3", NaN, 1e21, null, undefined])
    assert.equal(normalizeNumberText(input), null, String(input));
});
test("a negative Persian number carries its sign on the left, a zero carries none", () => {
  assert.equal(formatNumber(-5), "\u200e\u2212۵");
  assert.equal(formatNumber(-1234.5, { fractionDigits: 2 }), "\u200e\u2212۱٬۲۳۴٫۵۰");
  assert.equal(formatNumber(-1234, { digits: "latin" }), "-1,234");
  assert.equal(formatNumber(-0.4, { fractionDigits: 0 }), "۰");
  assert.equal(formatNumber(-0.4, { fractionDigits: 0, digits: "latin" }), "0");
  assert.equal(formatNumber(-0, { fractionDigits: 1 }), "۰٫۰");
  assert.equal(formatNumber(-0.04, { fractionDigits: 2, digits: "latin" }), "-0.04");
  assert.equal(formatNumber(-1e-7, { digits: "latin" }), "-0.0000001");
  for (const value of [-5, -1234.5, -1234567, 0.25])
    assert.equal(parseNumber(formatNumber(value)), value);
});
test("minimumIntegerDigits pads before grouping", () => {
  assert.equal(formatNumber(1, { minimumIntegerDigits: 2 }), "۰۱");
  assert.equal(formatNumber(12, { minimumIntegerDigits: 2 }), "۱۲");
  assert.equal(formatNumber(123, { minimumIntegerDigits: 2 }), "۱۲۳");
  assert.equal(formatNumber(-1, { minimumIntegerDigits: 2, digits: "latin" }), "-01");
  assert.equal(formatNumber(-0.4, { minimumIntegerDigits: 2, fractionDigits: 0, digits: "latin" }), "00");
  assert.equal(formatNumber(1.5, { minimumIntegerDigits: 4, digits: "latin" }), "0,001.5");
  assert.equal(formatNumber(1, { minimumIntegerDigits: 21, grouping: false, digits: "latin" }), "1".padStart(21, "0"));
  for (const minimumIntegerDigits of [0, 22, 1.5, NaN])
    assert.throws(() => formatNumber(1, { minimumIntegerDigits }), RangeError);
  for (const value of [7, -7]) {
    assert.equal(parseNumber(formatNumber(value, { minimumIntegerDigits: 3 })), value);
    assert.equal(parseNumber(formatNumber(value, { minimumIntegerDigits: 7, grouping: false })), value);
    assert.equal(parseNumber(formatNumber(value, { minimumIntegerDigits: 7 })), null);
  }
});
test("fractionDigits builds one formatter per value", () => {
  const original = Intl.NumberFormat;
  let built = 0;

  Intl.NumberFormat = new Proxy(original, {
    construct(target, args) {
      built++;

      return new target(...args);
    },
  });
  try {
    formatNumber(1.5, { fractionDigits: 3 });
    built = 0;
    for (let i = 0; i < 100; i++) formatNumber(i / 7, { fractionDigits: 3 });
    assert.equal(formatNumber(1.5, { fractionDigits: 3.7, digits: "latin" }), "1.500");
    assert.equal(built, 0);
    formatNumber(1.5, { fractionDigits: 100 });
    for (let round = 0; round < 2; round++)
      for (const fractionDigits of [101, 100.5, -1, -0.5, NaN])
        assert.throws(() => formatNumber(1, { fractionDigits }), RangeError, String(fractionDigits));
  } finally {
    Intl.NumberFormat = original;
  }
});
