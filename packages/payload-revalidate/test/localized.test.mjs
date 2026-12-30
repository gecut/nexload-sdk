import assert from "node:assert/strict";
import { test } from "node:test";

import { flattenLocales } from "../dist/localized.js";

const FIELDS = [
  { name: "slug", type: "text", localized: true },
  { name: "title", type: "text" },
  { name: "content", type: "json", localized: true },
  { name: "labels", type: "json" },
];
const flatten = (doc, locale = "en") =>
  flattenLocales(doc, FIELDS, locale, ["fa", "en"]);

test("a localized field gets its value of the locale and other fields stay", () => {
  assert.deepEqual(
    flatten({ id: 1, slug: { fa: "a", en: "b" }, title: "t", labels: { en: "x" } }),
    { id: 1, slug: "b", title: "t", labels: { en: "x" } },
  );
});

test("a missing locale gives undefined", () => {
  assert.equal(flatten({ slug: { fa: "a" } }).slug, undefined);
  assert.equal(flatten({ slug: {} }).slug, undefined);
});

test("a stored value of a locale that is not in the config is ignored", () => {
  assert.equal(flatten({ slug: { de: "c", en: "b" } }).slug, "b");
});

test("a value that is already flat stays", () => {
  // A hook that writes another document with the request of a restore gets such a previous document.
  const flat = { slug: "b", content: { root: { en: "x" } } };

  assert.deepEqual(flatten(flat), flat);
  assert.deepEqual(flatten({ slug: null, content: ["a"] }), {
    slug: null,
    content: ["a"],
  });
});

test("a field that the document does not have is not added", () => {
  assert.deepEqual(flatten({ id: 1 }), { id: 1 });
});

test("the input object is not changed", () => {
  const doc = { slug: { fa: "a", en: "b" } };

  flatten(doc);
  assert.deepEqual(doc, { slug: { fa: "a", en: "b" } });
});
