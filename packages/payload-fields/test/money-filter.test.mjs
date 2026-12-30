import assert from "node:assert/strict";
import test from "node:test";

import { messages } from "../dist/i18n/messages.js";
import { moneyField } from "../dist/index.js";
import { mountAdmin } from "./admin-harness.mjs";

const box = {
  contains: () => false,
  closest: () => {
    const item = {};
    item.parentElement = { children: [item] };

    return item;
  },
};
const one = (operator, value) => ({ or: [{ and: [{ price: { [operator]: value } }] }] });

/** Mounts the filter that `moneyField` gives to Payload, on the only condition of the query. */
const mountFilter = async (options, where) => {
  const { path, clientProps } = moneyField({ name: "price", currency: "IRR", ...options }).admin.components.Filter;
  assert.equal(path, "@nexload-sdk/payload-fields/admin/money-filter#MoneyFilter");
  const view = await mountAdmin("money-filter", "MoneyFilter", clientProps, {
    query: { limit: 10, where }, dom: (type, { className }) => (className === "money-filter" ? box : undefined),
  });
  globalThis.document = new EventTarget();
  globalThis.window = new EventTarget();
  view.all();
  view.all();

  return view;
};
const input = (view) => view.find("input").props;
const type = (view, text) => input(view).onChange({ target: { value: text } });
const valueOf = (view) => view.state.query.where.or[0].and[0].price;
const alerts = (view) => view.all().filter((element) => element.props.role === "alert").map((element) => element.props.children);

const inToman = { displayCurrency: "IRT" };
const inDollars = { currency: { code: "USD", label: "$", fractionDigits: 2 }, display: { digits: "latin" } };

test("the filter reads an amount in the currency that the list shows", async () => {
  for (const [options, operator, text, value, settled] of [
    [inToman, "equals", "1250", "12500", "۱٬۲۵۰"],
    [inToman, "greater_than", "۱۰۰٬۰۰۰", "1000000", "۱۰۰٬۰۰۰"],
    [inToman, "less_than_equal", "1.5", "15", "۱٫۵"],
    [{ currency: "IRT", displayCurrency: "IRR" }, "equals", "12500", "1250", "۱۲٬۵۰۰"],
    [{}, "equals", "12500", "12500", "۱۲٬۵۰۰"],
    [inDollars, "greater_than_equal", "12.50", "1250", "12.50"],
    [inToman, "equals", "-7", "-70", "\u200e\u2212۷"],
    [inToman, "in", "1,250، 2000, 1250", "12500,20000", "۱٬۲۵۰، ۲٬۰۰۰"],
    [inDollars, "not_in", "1,250; 3", "125000,300", "1,250.00, 3.00"],
  ]) {
    const view = await mountFilter(options, one(operator));
    type(view, text);
    assert.deepEqual(valueOf(view), { [operator]: value }, text);
    assert.deepEqual([input(view).value, input(view)["aria-invalid"]], [text, false]);
    input(view).onBlur();
    assert.equal(input(view).value, settled);
    // The text of the value names the same amounts.
    type(view, settled);
    assert.deepEqual(valueOf(view), { [operator]: value }, settled);
    assert.equal(view.state.queries.length, 1);
  }
});

test("the filter names the currency", async () => {
  for (const [options, label] of [[inToman, "تومان"], [{}, "ریال"], [inDollars, "$"]]) {
    const { placeholder, "aria-label": name } = input(await mountFilter(options, one("equals")));
    assert.deepEqual([placeholder, name], [label, `fa general:enterAValue (${label})`]);
  }
});

test("text that names no exact amount does not reach the query", async () => {
  for (const [options, operator, text] of [
    [inToman, "equals", "125,5"], [inToman, "equals", "1.25"], [inToman, "in", "5, هزار"], [{ currency: "IRT", displayCurrency: "IRR" }, "equals", "12505"],
  ]) {
    const view = await mountFilter(options, one(operator));
    type(view, text);
    assert.deepEqual(view.state.queries, [], text);
    assert.equal(input(view)["aria-invalid"], true);
    assert.deepEqual(alerts(view), []);
    document.activeElement = {};
    document.dispatchEvent(new Event("focusout"));
    await new Promise((resolve) => { setTimeout(resolve); });
    assert.deepEqual(alerts(view), [messages.fa["money.unreadable"]]);
  }
});

test("a link and another operator keep the amount", async () => {
  const view = await mountFilter(inToman, one("equals", "12500"));
  assert.equal(input(view).value, "۱٬۲۵۰");
  assert.deepEqual(view.state.queries, []);
  type(view, "2000");
  // Payload writes the value of its own state after a change of the operator.
  view.state.query = { ...view.state.query, where: one("greater_than", "12500") };
  view.all();
  view.all();
  assert.deepEqual(valueOf(view), { greater_than: "20000" });
  assert.equal(input(view).value, "2000");

  assert.equal(input(await mountFilter(inToman, one("in", ["12500", 20000]))).value, "۱٬۲۵۰، ۲٬۰۰۰");
  assert.equal(input(await mountFilter(inToman, one("equals", "many"))).value, "many");
});

test("exists has a choice of its own, and a filter of the host stays", async () => {
  const view = await mountFilter(inToman, one("exists"));
  assert.equal(view.find("input"), undefined);
  view.find("select").props.onChange({ target: { value: "true" } });
  assert.deepEqual(valueOf(view), { exists: "true" });

  for (const Filter of ["/own#Filter", false]) {
    assert.equal(moneyField({ name: "price", currency: "IRT", overrides: { admin: { components: { Filter } } } }).admin.components.Filter, Filter);
  }
});
