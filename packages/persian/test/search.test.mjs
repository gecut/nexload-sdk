import assert from "node:assert/strict";
import { test } from "node:test";

import {
  escapeLikePattern as rootEscapeLikePattern,
  toSearchIndexText as rootToSearchIndexText,
  toSearchKey as rootToSearchKey,
  toSearchQuery as rootToSearchQuery,
} from "../dist/index.mjs";
import {
  escapeLikePattern,
  toSearchIndexText,
  toSearchKey,
  toSearchQuery,
} from "../dist/text/index.mjs";

test("toSearchKey normalizes ZWNJ, whitespace, Arabic letters, and digits", () => {
  assert.equal(toSearchKey("میز ‌ تحریر"), "میز تحریر");
  assert.equal(toSearchKey("‌"), "");
  assert.equal(toSearchKey("كيف"), "کیف");
  assert.equal(toSearchKey("۱۲۳"), "123");
  assert.equal(toSearchKey("١٢٣"), "123");
  assert.equal(toSearchKey(null), "");
  assert.equal(toSearchKey(undefined), "");
});

test("escapeLikePattern escapes backslash, percent, and underscore", () => {
  assert.equal(escapeLikePattern("50%_off\\x"), "50\\%\\_off\\\\x");
  assert.equal(escapeLikePattern("abc"), "abc");
});

test("toSearchQuery normalizes, deduplicates, escapes, and caps tokens", () => {
  assert.equal(toSearchQuery("  "), "");
  assert.equal(toSearchQuery("میز میز تحریر"), "میز تحریر");
  assert.equal(toSearchQuery("100%"), "100\\%");

  const tenWords = "one two three four five six seven eight nine ten";
  assert.equal(
    toSearchQuery(tenWords),
    "one two three four five six seven eight",
  );
  assert.equal(toSearchQuery(tenWords, { maxTokens: 2 }), "one two");
});

test("toSearchQuery escape:false leaves LIKE characters raw", () => {
  assert.equal(toSearchQuery("100% a_b", { escape: false }), "100% a_b");
  assert.equal(toSearchQuery("100%", { escape: true }), "100\\%");
});

test("toSearchQuery throws TypeError for invalid maxTokens", () => {
  for (const maxTokens of [0, -1, 1.5, Number.NaN, Infinity]) {
    assert.throws(
      () => toSearchQuery("a b", { maxTokens }),
      {
        name: "TypeError",
        message: "toSearchQuery: maxTokens must be a positive integer",
      },
    );
  }
});

test("toSearchIndexText normalizes values and appends joined ZWNJ tokens", () => {
  assert.equal(toSearchIndexText("می‌توان"), "می توان میتوان");
  assert.equal(toSearchIndexText("كتاب", null, "۱۲"), "کتاب 12");
  assert.equal(toSearchIndexText("‌", undefined, ""), "");
});

test("root entry re-exports all search helpers", () => {
  assert.equal(typeof rootToSearchKey, "function");
  assert.equal(typeof rootEscapeLikePattern, "function");
  assert.equal(typeof rootToSearchQuery, "function");
  assert.equal(typeof rootToSearchIndexText, "function");
  assert.equal(rootToSearchKey("میز ‌ تحریر"), "میز تحریر");
  assert.equal(rootEscapeLikePattern("50%_off"), "50\\%\\_off");
  assert.equal(rootToSearchQuery("100%"), "100\\%");
  assert.equal(rootToSearchIndexText("می‌توان"), "می توان میتوان");
});
