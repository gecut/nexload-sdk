import assert from "node:assert/strict";
import test from "node:test";

import { DayPicker } from "@daypicker/persian";

import { messages } from "../dist/i18n/messages.js";
import { importAdmin, mountAdmin } from "./admin-harness.mjs";

const ui = `data:text/javascript,${encodeURIComponent("export const useListQuery = () => {}, useTranslation = () => {};")}`;
const { toFilterValue } = await importAdmin("jalali-date-filter", { "@payloadcms/ui": ui });

const read = (text, operator, appearance = "dayOnly") => toFilterValue(text, operator, { appearance, timeZone: "Asia/Tehran" });

const START = "2025-09-23T20:30:00.000Z";
const NOON = "2025-09-24T08:30:00.000Z";
const TEN = "2025-09-24T06:30:00.000Z";
const END = "2025-09-24T20:29:59.999Z";
const NEXT_NOON = "2025-09-25T08:30:00.000Z";
const DAY = "2025-09-24";
const NEXT_DAY = "2025-09-25";
/** The instants that this package and the date input of Payload store for a day. */
const storedOn = (day) => ["08:30", "12:00", "11:30", "11:15"].map((time) => `${day}T${time}:00.000Z`).join();

test("the value of a day follows the operator", () => {
  for (const [operators, day, moment, momentWithTime] of [
    [["equals", "not_equals"], DAY, null, TEN],
    [["greater_than_equal", "less_than"], START, START, TEN],
    [["greater_than", "less_than_equal"], END, END, TEN],
  ]) {
    for (const operator of operators) {
      assert.equal(read("1404/07/02", operator), day, operator);
      assert.equal(read("1404/07/02", operator, "dayAndTime"), moment, operator);
      assert.equal(read("1404/07/02 10:00", operator, "dayAndTime"), momentWithTime, operator);
    }
  }
  for (const text of ["۱۴۰۴/۷/۲", "1404-07-02", "2025-09-24"]) assert.equal(read(text, "greater_than_equal"), START, text);
  for (const text of ["1404/07", "1404/13/01", "tomorrow", "1404/07/02،"]) assert.equal(read(text, "equals"), null, text);
});

test("a date in a Jalali year is Jalali with dashes and a time too, as in the input of the field", () => {
  for (const text of ["1404-07-02 10:00", "۱۴۰۴-۷-۲ ۱۰:۰۰", " 1404/07/02 10:00 "]) {
    for (const operator of ["equals", "greater_than_equal"]) assert.equal(read(text, operator, "dayAndTime"), TEN, text);
    for (const [operator, value] of [["equals", DAY], ["in", storedOn(DAY)], ["greater_than_equal", START], ["less_than_equal", END]]) {
      assert.equal(read(text, operator), value, `${text} ${operator}`);
    }
    assert.equal(read(text, "equals", "monthOnly"), "2025-09-23T08:30:00.000Z", text);
  }
  for (const text of ["1404-07-02T10:00", "1404-07-02T10:00Z", "1404-13-01 10:00"]) {
    for (const appearance of ["dayOnly", "monthOnly", "dayAndTime"]) assert.equal(read(text, "equals", appearance), null, `${text} ${appearance}`);
  }
});

test("the invisible marks of right-to-left text do not count", () => {
  for (const text of ["\u200e1404/07/02", "1404-07-02\u200f", "\u2067 1404/07/02\u2069"]) assert.equal(read(text, "greater_than_equal"), START, JSON.stringify(text));
  assert.equal(read("\u200e1404-07-02 10:00\u200f", "equals", "dayAndTime"), TEN);
});

test("a day is the instant of the field where noon lies in another day of UTC", () => {
  const noon = (timeZone, operator) => toFilterValue("1404/07/02", operator, { appearance: "dayOnly", timeZone });
  for (const operator of ["equals", "in"]) assert.equal(noon("Pacific/Kiritimati", operator), "2025-09-23T22:00:00.000Z");
  assert.equal(noon("America/New_York", "equals"), DAY);
  assert.equal(noon("UTC", "in"), `${DAY}T12:00:00.000Z,${DAY}T11:30:00.000Z,${DAY}T11:15:00.000Z`);
  // Only a whole day is found by its name.
  assert.equal(read("1404/07/02", "equals", "monthOnly"), "2025-09-23T08:30:00.000Z");
});

test("a list holds the instants of each day", () => {
  for (const operator of ["in", "not_in"]) {
    for (const separator of ["، ", ",", " , "]) {
      assert.equal(read(`1404/07/02${separator}1404/07/03`, operator), `${storedOn(DAY)},${storedOn(NEXT_DAY)}`);
    }
    assert.equal(read("1404/07/02، 1404-7-2", operator), storedOn(DAY), "a day that is written twice");
    assert.equal(read("1404/07/02، 1404/07", operator), null);
    assert.equal(read("1404/07/02 10:00، 1404/07/03 12:00", operator, "dayAndTime"), `${TEN},${NEXT_NOON}`);
    assert.equal(read("1404/07/02 10:00، 1404/07/03", operator, "dayAndTime"), null);
  }
});

test("a month reaches from its first to its last day", () => {
  assert.equal(read("1404/07/15", "greater_than_equal", "monthOnly"), "2025-09-22T20:30:00.000Z");
  assert.equal(read("1404/07/15", "less_than_equal", "monthOnly"), "2025-10-22T20:29:59.999Z");
  assert.equal(read("1404/07/15", "equals", "monthOnly"), "2025-09-23T08:30:00.000Z");
});

/** The element of the filter inside the lists of Payload's `WhereBuilder`. */
const boxAt = (place) => ({
  contains: () => false,
  closest: (selector) => {
    if (!place) return null;
    const children = Array.from({ length: 5 }, () => ({}));
    const item = children[selector.includes("or-filters") ? place[0] : place[1]];
    item.parentElement = { children };

    return item;
  },
});

const condition = (operator, value, name = "startsAt") => ({ [name]: { [operator]: value } });

/** Mounts the filter at `place` of a query. The first render finds the place and the second one shows the condition, as in the page. */
const mountFilter = async (where, { place = [0, 0], appearance = "dayOnly", ...state } = {}) => {
  const view = await mountAdmin("jalali-date-filter", "JalaliDateFilter", {
    appearance, display: { digits: "latin" }, name: "startsAt", timeZone: "Asia/Tehran",
  }, { query: { limit: 10, where }, dom: (type, { className }) => (className === "jalali-date-filter" ? boxAt(place) : undefined), ...state });
  globalThis.document = new EventTarget();
  globalThis.window = new EventTarget();
  view.all();
  view.all();

  return view;
};
const one = (operator, value) => ({ or: [{ and: [condition(operator, value)] }] });
const input = (view) => view.find("input").props;
const type = (view, text) => input(view).onChange({ target: { value: text } });
const valueOf = (view) => Object.values(view.state.query.where.or[0].and[0])[0];
const alerts = (view) => view.all().filter((element) => element.props.role === "alert").map((element) => element.props.children);
/** What Payload's `Condition` does: it writes the value that it got at first, or none. */
const changeOperator = (view, operator, value) => { view.state.query = { ...view.state.query, where: one(operator, value) }; };

test("a typed day filters the list, and unreadable text does not", async () => {
  const view = await mountFilter(one("equals"));
  assert.equal(input(view).value, "");
  assert.equal(input(view).disabled, false);
  assert.equal(input(view)["aria-label"], "fa general:enterAValue");

  type(view, "1404/07/");
  assert.deepEqual(view.state.queries, []);
  assert.equal(input(view)["aria-invalid"], true);
  assert.equal(input(view).value, "1404/07/");
  // The person is still busy with the text.
  assert.deepEqual(alerts(view), []);
  document.activeElement = {};
  document.dispatchEvent(new Event("focusout"));
  await new Promise((resolve) => { setTimeout(resolve); });
  assert.deepEqual(alerts(view), [messages.fa["date.invalid"]]);

  type(view, "1404/7/2");
  assert.deepEqual(view.state.queries, [one("equals", DAY)]);
  assert.deepEqual([input(view).value, input(view)["aria-invalid"]], ["1404/7/2", false]);
  input(view).onBlur();
  assert.equal(input(view).value, "1404/07/02");
  assert.equal(view.state.queries.length, 1);

  type(view, "1404/7");
  assert.equal(view.state.queries.length, 1);
  type(view, "");
  assert.equal(view.state.queries.length, 2);
  assert.deepEqual(valueOf(view), { equals: undefined });
  assert.equal(input(view)["aria-invalid"], false);
});

test("only the condition at the place of the filter changes", async () => {
  const where = {
    or: [
      { and: [condition("equals", "x", "title")] },
      { and: [condition("equals", "y", "title"), condition("equals", NOON), condition("less_than")] },
    ],
  };
  const before = structuredClone(where);
  const view = await mountFilter(where, { place: [1, 2] });
  assert.equal(input(view).value, "");
  type(view, "1404/07/02");

  const [next] = view.state.queries;
  assert.deepEqual(next.or[1].and[2], condition("less_than", START));
  assert.equal(next.or[0], where.or[0]);
  assert.equal(next.or[1].and[0], where.or[1].and[0]);
  assert.equal(next.or[1].and[1], where.or[1].and[1]);
  assert.deepEqual(where, before);
});

test("the short forms of a query in a link are read as Payload shows them", async () => {
  for (const [where, place] of [
    [condition("equals", NOON), [0, 0]],
    [{ and: [condition("equals", "x", "title"), condition("equals", NOON)] }, [0, 1]],
    [{ or: [condition("equals", "x", "title"), condition("equals", NOON)] }, [1, 0]],
  ]) {
    const view = await mountFilter(where, { place });
    assert.equal(input(view).value, "1404/07/02");
    assert.deepEqual(view.state.queries, []);
    type(view, "1404/07/03");
    assert.deepEqual(view.state.queries[0].or[place[0]].and[place[1]], condition("equals", NEXT_DAY));
  }
});

test("a value of the query is shown as Jalali text", async () => {
  for (const [operator, value, appearance, text] of [
    ["less_than_equal", END, "dayOnly", "1404/07/02"],
    // Payload's own filter writes a day like this one.
    ["equals", "2025-09-24", "dayOnly", "1404/07/02"],
    ["greater_than_equal", START, "dayAndTime", "1404/07/02"],
    ["less_than_equal", END, "dayAndTime", "1404/07/02"],
    ["less_than_equal", START, "dayAndTime", "1404/07/02 00:00"],
    ["equals", TEN, "dayAndTime", "1404/07/02 10:00"],
    ["in", `${NOON},${NEXT_NOON}`, "dayOnly", "1404/07/02, 1404/07/03"],
    ["in", [NOON, NEXT_NOON], "dayOnly", "1404/07/02, 1404/07/03"],
    ["in", `${storedOn(DAY)},${storedOn(NEXT_DAY)}`, "dayOnly", "1404/07/02, 1404/07/03"],
  ]) {
    const view = await mountFilter(one(operator, value), { appearance });
    assert.equal(input(view).value, text, `${operator} ${value}`);
    assert.equal(input(view)["aria-invalid"], false);
    assert.deepEqual(view.state.queries, []);
  }

  const view = await mountFilter(one("equals", "soon"));
  assert.deepEqual([input(view).value, input(view)["aria-invalid"]], ["soon", true]);
  assert.deepEqual(alerts(view), [messages.fa["date.invalid"]]);

  // Another query, for example of a preset.
  view.state.query = { where: one("equals", NOON) };
  assert.equal(input(view).value, "1404/07/02");
});

test("a new operator uses the right edge of the same day", async () => {
  // Payload writes the value that it got at first, or none, whatever the person typed since.
  for (const first of [undefined, NEXT_NOON]) {
    const view = await mountFilter(one("equals", first));
    type(view, "1404/07/02");
    view.all();
    for (const [operator, value] of [["greater_than_equal", START], ["less_than_equal", END], ["equals", DAY], ["in", storedOn(DAY)]]) {
      for (const written of new Set([undefined, first])) {
        const writes = view.state.queries.length;
        changeOperator(view, operator, written);
        assert.equal(input(view).value, "1404/07/02");
        assert.deepEqual(valueOf(view), { [operator]: value });
        view.all();
        assert.equal(view.state.queries.length, writes + 1);
        changeOperator(view, "not_equals", NOON);
        view.all();
      }
    }
  }
});

test("a day of the query keeps its meaning when the operator changes", async () => {
  const view = await mountFilter(one("greater_than_equal", START), { appearance: "dayAndTime" });
  changeOperator(view, "less_than_equal", undefined);
  assert.equal(input(view).value, "1404/07/02");
  assert.deepEqual(valueOf(view), { less_than_equal: END });

  // Payload removes the value once more, a moment later.
  view.all();
  view.state.query = { ...view.state.query, where: one("less_than_equal") };
  assert.equal(input(view).value, "1404/07/02");
  assert.deepEqual(valueOf(view), { less_than_equal: END });
  view.all();
  assert.equal(view.state.queries.length, 2);
});

test("an exact moment needs a time, and the message says so", async () => {
  const view = await mountFilter(one("greater_than_equal", START), { appearance: "dayAndTime" });
  changeOperator(view, "equals", START);
  assert.equal(input(view).value, "1404/07/02");
  assert.equal(input(view)["aria-invalid"], true);
  assert.deepEqual(alerts(view), [messages.fa["date.time"]]);
  // The start of the day is not what the person asked for.
  assert.deepEqual(valueOf(view), { equals: undefined });

  type(view, "1404/07/02 10:00");
  assert.deepEqual(valueOf(view), { equals: TEN });
  assert.deepEqual(alerts(view), []);
});

test("a typed time stays, also when it is the edge of a day", async () => {
  const view = await mountFilter(one("greater_than_equal"), { appearance: "dayAndTime" });
  type(view, "1404/07/02 00:00");
  input(view).onBlur();
  changeOperator(view, "less_than_equal", undefined);
  assert.equal(input(view).value, "1404/07/02 00:00");
  assert.deepEqual(valueOf(view), { less_than_equal: START });
});

test("another condition that moves to the place of the filter keeps its own value", async () => {
  const removeFirst = async (operator, value) => {
    const view = await mountFilter({ or: [{ and: [condition("greater_than_equal", START)] }, { and: [condition(operator, value)] }] });
    view.state.query = { where: one(operator, value) };

    return view;
  };
  const empty = await removeFirst("less_than_equal", undefined);
  assert.equal(input(empty).value, "");
  assert.deepEqual(empty.state.queries, []);

  const filled = await removeFirst("less_than_equal", "2025-09-25T20:29:59.999Z");
  assert.equal(input(filled).value, "1404/07/03");
  assert.deepEqual(filled.state.queries, []);

  // Payload still holds the value of the removed condition and writes it with the next operator.
  for (const stale of [START, "a title"]) {
    const view = await removeFirst("less_than_equal", "2025-09-25T20:29:59.999Z");
    view.all();
    changeOperator(view, "equals", stale);
    assert.equal(input(view).value, "1404/07/03", stale);
    assert.deepEqual(valueOf(view), { equals: NEXT_DAY });
  }
});

test("a new `or` group keeps the text of the condition before it", async () => {
  const add = (view) => { view.state.query = { ...view.state.query, where: { or: [...view.state.query.where.or, { and: [condition("equals", undefined, "title")] }] } }; };

  for (const [text, message] of [["1404/07/02", "date.time"], ["1404/0", "date.invalid"]]) {
    const view = await mountFilter(one("equals"), { appearance: "dayAndTime" });
    type(view, text);
    view.all();
    document.activeElement = {};
    document.dispatchEvent(new Event("focusout"));
    await new Promise((resolve) => { setTimeout(resolve); });
    add(view);
    assert.equal(input(view).value, text);
    assert.deepEqual(alerts(view), [messages.fa[message]]);
    assert.deepEqual(view.state.queries, []);
    // The filter still follows its condition.
    type(view, "1404/07/02 10:00");
    assert.deepEqual(valueOf(view), { equals: TEN });
    add(view);
    assert.equal(input(view).value, "1404/07/02 10:00");
    assert.equal(view.state.queries.length, 1);
  }

  // Another query with more groups has its own value.
  const view = await mountFilter(one("equals"));
  type(view, "1404/07/02");
  view.all();
  view.state.query = { where: { or: [{ and: [condition("equals", NEXT_DAY)] }, { and: [condition("equals", "x", "title")] }] } };
  assert.equal(input(view).value, "1404/07/03");
});

test("the text of another field is gone", async () => {
  const view = await mountFilter(one("equals"));
  type(view, "1404/07/02");
  view.all();
  view.props.name = "endsAt";
  view.state.query = { where: { or: [{ and: [condition("equals", undefined, "endsAt")] }] } };
  assert.equal(input(view).value, "");
  type(view, "1404/07/03");
  assert.deepEqual(view.state.query.where, { or: [{ and: [condition("equals", NEXT_DAY, "endsAt")] }] });
});

test("`exists` has a choice in place of a date", async () => {
  const view = await mountFilter(one("equals", NOON));
  changeOperator(view, "exists", undefined);
  assert.equal(view.find("input"), undefined);
  assert.equal(view.find("select").props.value, "");
  assert.deepEqual(view.all().filter(({ type: tag }) => tag === "option").map(({ props }) => [props.value, props.children]), [
    ["", ""], ["true", "fa general:true"], ["false", "fa general:false"],
  ]);
  assert.deepEqual(view.state.queries, []);

  view.find("select").props.onChange({ target: { value: "false" } });
  assert.deepEqual(valueOf(view), { exists: "false" });
  assert.equal(view.find("select").props.value, "false");

  const stored = await mountFilter(one("exists", "true"));
  assert.equal(stored.find("select").props.value, "true");
  // "true" is no date.
  changeOperator(stored, "equals", "true");
  assert.equal(input(stored).value, "");
  assert.deepEqual(valueOf(stored), { equals: undefined });
});

test("without a place in the filter of a list the input is disabled", async () => {
  for (const [where, options] of [[one("equals"), { place: null }], [undefined, {}], [{ or: [] }, {}]]) {
    const view = await mountFilter(where, options);
    assert.equal(input(view).disabled, true);
    assert.equal(input(view).value, "");
    type(view, "1404/07/02");
    assert.deepEqual(view.state.queries, []);
  }
});

test("a day of the calendar goes into the text", async () => {
  // A click on 1404/07/03.
  const pick = (view) => {
    input(view).onClick();
    const day = new Date(2025, 8, 25, 12);
    view.find(DayPicker).props.onSelect(day, day, {}, { detail: 1 });
  };
  for (const [operator, before, appearance, text, value] of [
    ["equals", "", "dayOnly", "1404/07/03", NEXT_DAY],
    ["greater_than_equal", "1404/07/02 10:00", "dayAndTime", "1404/07/03 10:00", "2025-09-25T06:30:00.000Z"],
    ["less_than", "", "dayAndTime", "1404/07/03", END.replace("20:29:59.999", "20:30:00.000")],
    ["in", "1404/07/02", "dayOnly", "1404/07/02, 1404/07/03", `${storedOn(DAY)},${storedOn(NEXT_DAY)}`],
    ["in", "1404/07/02, 14", "dayOnly", "1404/07/02, 1404/07/03", `${storedOn(DAY)},${storedOn(NEXT_DAY)}`],
    // The day is in the list already.
    ["in", "1404/07/02, 1404/7/3", "dayOnly", "1404/07/02, 1404/7/3", `${storedOn(DAY)},${storedOn(NEXT_DAY)}`],
    ["not_in", "1404/07/03, 14", "dayOnly", "1404/07/03", storedOn(NEXT_DAY)],
    // The same day with another time is another moment, and the person still has to write that time.
    ["in", "1404/07/03 10:00", "dayAndTime", "1404/07/03 10:00, 1404/07/03", "2025-09-25T06:30:00.000Z"],
  ]) {
    const view = await mountFilter(one(operator), { appearance });
    if (before) type(view, before);
    pick(view);
    assert.equal(input(view).value, text);
    assert.deepEqual(valueOf(view), { [operator]: value });
    assert.equal(view.find(DayPicker), undefined);
  }

  const view = await mountFilter(one("less_than_equal", END));
  input(view).onClick();
  assert.equal(view.find(DayPicker).props.selected.getDate(), 24);
});
