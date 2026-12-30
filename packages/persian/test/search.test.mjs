import assert from "node:assert/strict";
import { test } from "node:test";

import {
  escapeLikePattern as rootEscapeLikePattern,
  toSearchIndexText as rootToSearchIndexText,
  toSearchKey as rootToSearchKey,
  toSearchQuery as rootToSearchQuery,
} from "../dist/index.js";
import {
  escapeLikePattern,
  normalizePersianText,
  slugify,
  toSearchIndexText,
  toSearchKey,
  toSearchQuery,
} from "../dist/text/index.js";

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

const SPELLINGS = [
  ["مؤسسه", "موسسه"],
  ["خان\u06c0", "خانه"],
  ["مسأله", "مساله"],
  ["س\u0640لام", "سلام"],
  ["آینه", "اینه"],
  ["إسلام", "اسلام"],
  ["پائیز", "پاییز"],
  ["قهوة", "قهوه"],
  ["آب\u200cمیوه", "اب\u200cمیوه"],
];

test("both spellings of a word give one search key", () => {
  for (const [a, b] of SPELLINGS) assert.equal(toSearchKey(a), toSearchKey(b), a);
  assert.equal(toSearchKey("آین\u06c0 مؤسسه"), "اینه موسسه");
  assert.equal(toSearchKey("\u0640"), "");
  assert.equal(toSearchKey("سلام \u0640 دنیا"), "سلام دنیا");
});

test("each folded letter gives the same key composed, decomposed and as a presentation form", () => {
  for (const [key, ...forms] of [
    ["\u0627", "\u0623", "\u0627\u0654", "\ufe83"],
    ["\u0627", "\u0625", "\u0627\u0655", "\ufe87"],
    ["\u0627", "\u0622", "\u0627\u0653", "\ufe81"],
    ["\u0627", "\u0671", "\ufb50"],
    ["\u0648", "\u0624", "\u0648\u0654", "\ufe85"],
    ["\u06cc", "\u0626", "\u064a\u0654", "\u06cc\u0654", "\ufe89"],
    ["\u0647", "\u06c0", "\u0647\u0654", "\u06d5\u0654", "\ufba4"],
    ["\u0647", "\u0629", "\ufe93"],
  ]) for (const form of forms) {
    assert.equal(toSearchKey(form), key, JSON.stringify([...form].map((c) => c.codePointAt(0).toString(16))));
    assert.equal(toSearchKey(toSearchKey(form)), key);
  }
});

test("a query in one spelling finds the text in the other", () => {
  for (const [a, b] of SPELLINGS) for (const [typed, stored] of [[a, b], [b, a]]) {
    const indexed = toSearchIndexText(stored).split(" ");

    for (const query of [typed, typed.replaceAll("\u200c", "")])
      for (const token of toSearchQuery(query).split(" "))
        assert.ok(indexed.includes(token), `${query} in ${stored}`);
  }
});

test("display text and slugs keep their letters", () => {
  assert.equal(normalizePersianText("آین\u06c0 مؤسسه"), "آین\u06c0 مؤسسه");
  assert.equal(slugify("مؤسسه آینه"), "مؤسسه-آینه");
});
