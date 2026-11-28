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
