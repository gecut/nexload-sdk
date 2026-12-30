import assert from "node:assert/strict";
import test from "node:test";

import { searchKeyField as rootSearchKeyField } from "../dist/index.js";
import { searchKeyField } from "../dist/search/index.js";

test("searchKeyField builds indexed, hidden, readOnly text field", () => {
  const field = searchKeyField({
    name: "searchKey",
    sources: ["title", "sku"],
    localized: true,
  });

  assert.equal(field.name, "searchKey");
  assert.equal(field.type, "text");
  assert.equal(field.index, true);
  assert.equal(field.localized, true);
  assert.equal(field.admin?.hidden, true);
  assert.equal(field.admin?.readOnly, true);
  assert.equal(typeof rootSearchKeyField, "function");
  assert.equal(field.hooks?.beforeChange?.length, 1);
});

test("searchKeyField leaves out the index only when it is asked to", () => {
  const options = { name: "searchKey", sources: ["title"] };

  assert.equal(searchKeyField({ ...options, index: false }).index, false);
  assert.equal(searchKeyField({ ...options, index: true }).index, true);
  assert.equal(searchKeyField({ ...options, index: undefined }).index, true);
});

test("searchKeyField beforeChange hook merges data and originalDoc and ignores incoming value", async () => {
  const field = searchKeyField({
    name: "searchKey",
    sources: ["title", "sku"],
  });

  const hook = field.hooks.beforeChange[0];

  const merged = await hook({
    data: { title: "كتاب", searchKey: "hack" },
    originalDoc: { sku: "۱۲" },
    value: "hack",
  });

  assert.equal(merged, "کتاب 12");

  const zwnjResult = await hook({
    data: { title: "می‌توان" },
    originalDoc: {},
    value: "hack",
  });

  assert.equal(zwnjResult, "می توان میتوان");
});

test("searchKeyField treats explicit null in incoming data as cleared instead of falling back", async () => {
  const field = searchKeyField({
    name: "searchKey",
    sources: ["title", "sku"],
  });

  const hook = field.hooks.beforeChange[0];

  const cleared = await hook({
    data: { title: null },
    originalDoc: { title: "كتاب", sku: "۱۲" },
  });

  assert.equal(cleared, "12");
});

test("searchKeyField resolves sources from siblingData and previousSiblingDoc when nested", async () => {
  const field = searchKeyField({
    name: "searchKey",
    sources: ["title", "sku"],
  });

  const hook = field.hooks.beforeChange[0];

  const nested = await hook({
    data: { title: "root-title", sku: "999", meta: { title: "كتاب" } },
    originalDoc: { title: "root-old", sku: "888", meta: { sku: "۱۲" } },
    siblingData: { title: "كتاب" },
    previousSiblingDoc: { sku: "۱۲" },
  });

  assert.equal(nested, "کتاب 12");

  const newNestedWithoutPrev = await hook({
    data: { title: "root-title", sku: "999", meta: { title: "كتاب" } },
    originalDoc: { title: "root-old", sku: "888" },
    siblingData: { title: "كتاب" },
    previousSiblingDoc: undefined,
  });

  assert.equal(newNestedWithoutPrev, "کتاب");
});
