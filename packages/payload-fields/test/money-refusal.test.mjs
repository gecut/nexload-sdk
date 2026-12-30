import assert from "node:assert/strict";
import test from "node:test";

import { moneyField, payloadFieldsPlugin, UNREADABLE_ENTRY } from "../dist/index.js";

const price = (overrides) => moneyField({ name: "price", currency: "IRT", overrides });

/** The data that the plugin hands to Payload, for one collection and one global with the same fields. */
function normalize(fields, data) {
  const { collections, globals } = payloadFieldsPlugin()({
    collections: [{ slug: "orders", fields }],
    globals: [{ slug: "settings", fields }],
  });
  const before = structuredClone(data);
  const fromCollection = collections[0].hooks.beforeOperation.at(-1)({ args: { data }, collection: collections[0] }).data;
  const fromGlobal = globals[0].hooks.beforeOperation.at(-1)({ args: { data }, global: globals[0] }).data;

  assert.deepEqual(data, before, "the input stays as it was");
  assert.deepEqual(fromGlobal, fromCollection);

  return fromCollection;
}

test("the plugin reads an amount in every container of a collection and of a global", () => {
  const group = (fields, name) => ({ type: "group", ...(name === undefined ? {} : { name }), fields });
  const top = { data: { price: "125,000" }, read: { price: 125000 } };
  const sale = { data: { sale: { price: "125,000" } }, read: { sale: { price: 125000 } } };

  for (const [place, fields, { data, read }] of [
    ["top level", [price()], top],
    ["unnamed group", [group([price()])], top],
    ["group with an empty name", [group([price()], "")], top],
    ["named group", [group([price()], "sale")], sale],
    ["named group in an unnamed one", [group([group([price()], "sale")])], sale],
    ["row in an unnamed group", [group([{ type: "row", fields: [price()] }])], top],
    ["unnamed group in a row", [{ type: "row", fields: [group([price()])] }], top],
    ["unnamed tab", [{ type: "tabs", tabs: [{ label: "Sale", fields: [price()] }] }], top],
    ["named tab", [{ type: "tabs", tabs: [{ name: "sale", fields: [price()] }] }], sale],
  ]) assert.deepEqual(normalize(fields, data), read, place);
});

test("the plugin never hands Payload a text that it could cut", () => {
  for (const [text, expected] of [
    ["۱۲۵٬۰۰۰", 125000],
    ["125،000", 125000],
    ["\u200e\u2212۱۲۵٬۰۰۰", -125000],
    // A fraction stays a number, so that validation can refuse it.
    ["1,250.50", 1250.5],
    ["", null],
    [" \t ", null],
    ...["125هزار", "125,000 تومان", "125_000", "125,5", "1234,567", "1,2,3", "1e5", "9007199254740993"].map((text) => [text, UNREADABLE_ENTRY]),
  ]) assert.equal(normalize([price()], { price: text }).price, expected, text);

  const untouched = { price: 125000, title: "125,5" };
  assert.equal(normalize([price(), { name: "title", type: "text" }], untouched), untouched);
});

test("the plugin reads an amount in a block row without its type, which Payload takes from the stored row", () => {
  const block = (slug, ...fields) => ({ slug, fields });
  const text = (name) => ({ name, type: "text" });
  const group = (...fields) => ({ name: "sale", type: "group", fields });
  const read = (blocks, row) => normalize([{ name: "layout", type: "blocks", blocks }], { layout: [{ id: "a", ...row }] }).layout[0];

  assert.deepEqual(read([block("offer", price()), block("quote", text("note"))], { price: "125,5", note: "125,5" }), { id: "a", price: UNREADABLE_ENTRY, note: "125,5" });
  assert.deepEqual(read([block("offer", { type: "row", fields: [price()] }), block("gift", { type: "tabs", tabs: [{ label: "x", fields: [price()] }] })], { price: "125,000" }), { id: "a", price: 125000 });
  assert.deepEqual(read([block("offer", group(price())), block("gift", group(price()))], { sale: { price: "125,000" } }), { id: "a", sale: { price: 125000 } });
  // The same name can be plain text in another block, and that text must survive.
  assert.deepEqual(read([block("offer", price()), block("quote", text("price"))], { price: "125,5" }), { id: "a", price: "125,5" });
  assert.deepEqual(read([block("offer", price()), block("quote", text("price"))], { blockType: "offer", price: "125,5" }), { id: "a", blockType: "offer", price: UNREADABLE_ENTRY });
});

test("the refusal names the field by a label that is a function", async () => {
  const words = { "general:price": "Prix", "general:rows": "lignes", "general:offer": "Offre", "fields:block": "Bloc" };
  const t = (key) => words[key];
  const translated = (key) => ({ i18n, t }) => `${t(key)}${i18n.language === "fr" ? "" : "?"}`;
  const label = translated("general:price");
  const amount = price({ label });
  assert.equal(amount.label, label);

  const refusal = (path, data, flattenedFields) => amount.hooks.beforeValidate.at(-1)({
    collection: { slug: "orders", flattenedFields },
    data,
    field: amount,
    path,
    req: { i18n: { language: "fr", t }, payload: { blocks: {} }, t },
    value: UNREADABLE_ENTRY,
  }).then(assert.fail, (err) => err.data.errors[0].label);

  assert.equal(await refusal(["price"], {}, [amount]), "Prix");
  assert.equal(await refusal(["rows", 1, "price"], { rows: [{}, {}] }, [
    { name: "rows", type: "array", label: translated("general:rows"), flattenedFields: [amount] },
  ]), "Lignes 2 > Prix");
  assert.equal(await refusal(["layout", 0, "price"], { layout: [{ blockType: "offer" }] }, [
    { name: "layout", type: "blocks", blocks: [{ slug: "offer", labels: { singular: translated("general:offer") }, flattenedFields: [amount] }] },
  ]), "Layout > Bloc 1 (Offre) > Prix");
});
