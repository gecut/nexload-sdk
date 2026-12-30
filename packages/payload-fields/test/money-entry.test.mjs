import assert from "node:assert/strict";
import test from "node:test";

import { IRR, IRT } from "../dist/index.js";
import { importSource } from "./admin-harness.mjs";

const { moneyEntryText, readMoneyEntry, typesIntoOwnSeparators } = await importSource("admin/_money-entry.ts");
const persian = { locale: "fa-IR", digits: "persian", grouping: true, showCurrency: true };
const latin = { digits: "latin", grouping: true };
const inToman = { currency: IRR, display: persian, displayCurrency: "IRT" };

test("an amount in rials shows its odd rials in toman", () => {
  assert.equal(moneyEntryText(12345, inToman), "۱٬۲۳۴٫۵");
  assert.equal(readMoneyEntry("۱٬۲۳۴٫۵", inToman), 12345);
  assert.equal(moneyEntryText(12340, inToman), "۱٬۲۳۴");
  assert.equal(readMoneyEntry("۱٬۲۳۴", inToman), 12340);
  assert.equal(moneyEntryText(-5, { ...inToman, display: latin }), "\u200e-0.5");
});

test("the text of an amount always reads back to the same amount", () => {
  const cents = { code: "USD", label: "$", fractionDigits: 2 };
  const mils = { code: "KWD", label: "KD", fractionDigits: 3 };
  const displays = [undefined, {}, persian, latin, { digits: "latin", grouping: false }, ...["de-DE", "en-IN", "de-CH", "fr-FR", "sv-SE", "ar-EG", "en-US"].map((locale) => ({ locale }))];
  const amounts = [-12345, -5, 0, 7, 10, 12345, 125000, 9007199254740991, -9007199254740991, 9007199254740993 - 10];

  for (const display of displays) {
    for (const [currency, displayCurrency] of [[IRT], [IRR], [cents], [mils], [IRR, "IRT"]]) {
      const options = { currency, display, displayCurrency };
      for (const amount of amounts) assert.equal(readMoneyEntry(moneyEntryText(amount, options), options), amount, `${amount} ${currency.code} ${displayCurrency} ${JSON.stringify(display)}`);
    }
    const inRials = { currency: IRT, display, displayCurrency: "IRR" };
    for (const amount of [-12345, 0, 7, 900719925474099]) assert.equal(readMoneyEntry(moneyEntryText(amount, inRials), inRials), amount);
  }
});

test("a locale whose separators would be read in another way is not used in the input", () => {
  assert.equal(moneyEntryText(125000, { currency: IRT, display: { locale: "de-DE", digits: "latin" } }), "125,000");
  assert.equal(moneyEntryText(125000, { currency: IRT, display: { locale: "en-US" } }), "125,000");
});

test("the minus of an amount in Latin digits stays in front of it in a page from right to left", () => {
  for (const display of [latin, { locale: "en-US" }]) assert.equal(moneyEntryText(-125000, { currency: IRT, display }), "\u200e-125,000");
  assert.equal(moneyEntryText(-125000, { currency: IRT, display: { locale: "de-DE", grouping: false } }), "\u200e-125000");
  assert.equal(moneyEntryText(125000, { currency: IRT, display: latin }), "125,000");
});

test("a number that is no amount has no text", () => {
  for (const value of [NaN, Infinity, 1.5, 2 ** 53]) assert.equal(moneyEntryText(value, { currency: IRT, display: latin }), null, String(value));
  assert.equal(moneyEntryText(Number.MAX_SAFE_INTEGER, { currency: IRT, display: latin, displayCurrency: "IRR" }), null);
});

test("a text that is no exact amount is not read", () => {
  const toman = { currency: IRT, display: latin };
  for (const text of ["", "-", "125,5", "1,5", "125,", "12.5", "125هزار", "9007199254740993"]) assert.equal(readMoneyEntry(text, toman), null, text);
  assert.equal(readMoneyEntry("12345", { ...toman, displayCurrency: "IRR" }), null, "half a toman");
  assert.equal(readMoneyEntry("12,340", { ...toman, displayCurrency: "IRR" }), 1234);
  assert.ok(Object.is(readMoneyEntry("-0", toman), 0));
});

test("separators are the own ones only when somebody types digits between them or deletes", () => {
  const own = [
    ["1,000", "1,0005"], ["1,000", "1,0500"], ["1,000", "91,000"], ["", "1"], ["1,000", "1,000."], ["1,000", "1,00x0"],
    ["1,000", "1,00"], ["1,000", "1000"], ["125,000", "125,"], ["1,000", ""], ["1,111", "1,11"], ["1,111", "1,1111"],
  ];
  const others = [
    ["1,000", "1,000,"], ["125", "125,"], ["۱۲۵", "۱۲۵٬"], ["125", "125\u00a0"], ["1,000", "125,5"], ["1,000", "1,5"], ["1,000", "2,000"], ["", "1,000"], ["1,000", "1,00055"],
  ];
  for (const [previous, next] of own) assert.equal(typesIntoOwnSeparators(previous, next), true, `${previous} -> ${next}`);
  for (const [previous, next] of others) assert.equal(typesIntoOwnSeparators(previous, next), false, `${previous} -> ${next}`);
});

test("the browser's own word on the edit wins over the comparison of the texts", () => {
  const typed = (data) => ({ inputType: "insertText", data });
  const pasted = (data) => ({ inputType: "insertFromPaste", data });
  // A digit over a selection.
  assert.equal(typesIntoOwnSeparators("125,000", "13,000", typed("3")), true);
  assert.equal(typesIntoOwnSeparators("1,000", "1,5", typed("5")), true);
  assert.equal(typesIntoOwnSeparators("1,000", "1,0,00", typed(",")), false);
  // The pasted text is the beginning of the old one, so the comparison sees only a deletion.
  assert.equal(typesIntoOwnSeparators("125,500", "125,5", pasted("125,5")), false);
  assert.equal(typesIntoOwnSeparators("125,500", "125,5", pasted(null)), false);
  assert.equal(typesIntoOwnSeparators("125,500", "125,5", { inputType: "deleteContentBackward", data: null }), true);
  assert.equal(typesIntoOwnSeparators("125,500", "125,5", { inputType: "historyUndo", data: null }), false);
  // A keyboard that composes sends the whole word again.
  assert.equal(typesIntoOwnSeparators("1,000", "1,0005", { inputType: "insertCompositionText", data: "1,0005" }), true);
  // Not every program that fills an input names its edit.
  assert.equal(typesIntoOwnSeparators("1,000", "1,0005", {}), true);
});
