import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { gregorianToJalali, toJalali } from "@nexload-sdk/persian/date";
import { DayPicker } from "react-day-picker/persian";

import { messages } from "../dist/i18n/messages.js";
import { UNREADABLE_ENTRY } from "../dist/index.js";
import { mountAdmin } from "./admin-harness.mjs";

const stored = "2025-09-24T06:45:00.000Z"; // 1404/07/02 10:15 in Tehran

const mountDate = async (appearance, state = {}, props = {}) => {
  const view = await mountAdmin("jalali-date-field", "JalaliDateFieldComponent", {
    appearance,
    display: { digits: "latin", timeZone: "Asia/Tehran" },
    field: { name: "startsAt" },
    path: "startsAt",
    ...props,
  }, { value: stored, ...state });
  // The open calendar listens on the document and on the window.
  globalThis.document = new EventTarget();
  globalThis.window = new EventTarget();

  return view;
};

// Sends a key press on the way of a browser, in the capture phase: the window first, then the document.
const pressKey = (key, target) => {
  let stopped = false;
  const event = () => Object.defineProperties(new Event("keydown"), {
    key: { value: key },
    target: { value: target },
    stopImmediatePropagation: { value: () => { stopped = true; } },
  });
  window.dispatchEvent(event());
  if (!stopped) document.dispatchEvent(event());
};

const type = (view, text) => view.find("input").props.onChange({ target: { value: text } });
const byClass = (view, name) => view.all().find((element) => element.props.className === `jalali-date-field__${name}`);
const open = (view) => view.find("input").props.onClick();
// What the calendar calls for a click on 1404/07/03. `detail` is 0 for a key and for assistive technology.
const chooseDay = (view, detail = 1) => {
  const day = new Date(2025, 8, 25, 12);
  view.find(DayPicker).props.onSelect(day, day, {}, { detail });
};
// A mouse click on a day. `detail` counts the clicks that follow each other at one place. Returns what reached the page.
const clickDay = (view, detail) => {
  const { onMouseDown, onClickCapture } = byClass(view, "calendar").props;
  let focuses = true;
  let reachesDay = true;
  if (detail) onMouseDown({ detail, preventDefault: () => { focuses = false; } });
  onClickCapture({ detail, stopPropagation: () => { reachesDay = false; } });
  if (reachesDay) chooseDay(view, detail);

  return { focuses, reachesDay };
};
const jalali = (date) => gregorianToJalali(date.getFullYear(), date.getMonth() + 1, date.getDate());
const alerts = (view) => view.all().filter((element) => element.props.role === "alert").map((element) => element.props.children);

test("an unreadable date is sent", async () => {
  const view = await mountDate("dayAndTime");
  assert.equal(view.find("input").props.value, "1404/07/02 10:15");

  type(view, "1404/07");
  assert.equal(view.state.value, UNREADABLE_ENTRY);
  assert.equal(view.find("input").props.value, "1404/07");
  assert.deepEqual(alerts(view), [messages.fa["date.invalid"]]);

  view.find("input").props.onBlur();
  assert.equal(view.find("input").props.value, "1404/07");

  open(view);
  chooseDay(view);
  assert.equal(view.state.value, "2025-09-25T06:45:00.000Z");
  assert.equal(view.find("input").props.value, "1404/07/03 10:15");
  assert.deepEqual(alerts(view), []);
});

test("the calendar keeps the last readable day", async () => {
  const view = await mountDate("dayAndTime");
  type(view, "1404/07/05 08:00");
  type(view, "1404/07/05 08:");
  assert.equal(view.state.value, UNREADABLE_ENTRY);
  open(view);
  assert.equal(view.find(DayPicker).props.selected.getDate(), 27);
});

test("a half-typed time keeps the day", async () => {
  const view = await mountDate("timeOnly");
  type(view, "11:");
  assert.equal(view.state.value, UNREADABLE_ENTRY);
  type(view, "11:30");
  assert.equal(view.state.value, "2025-09-24T08:00:00.000Z");
});

test("after a remount the stored day is the last readable one", async () => {
  const view = await mountDate("timeOnly", { value: UNREADABLE_ENTRY, field: { initialValue: stored } });
  assert.equal(view.find("input").props.value, UNREADABLE_ENTRY);
  assert.deepEqual(alerts(view), [messages.fa["date.invalid"]]);
  type(view, "11:30");
  assert.equal(view.state.value, "2025-09-24T08:00:00.000Z");
});

test("one message", async () => {
  const view = await mountDate("dayOnly", { field: { showError: true, errorMessage: "x" } });
  assert.equal(view.find("FieldError").props.showError, true);
  assert.equal(view.find("FieldError").props.path, "startsAt");

  type(view, "1404/07");
  assert.deepEqual(alerts(view), [messages.fa["date.invalid"]]);
  assert.equal(view.find("FieldError").props.showError, false);
  // Payload's FieldError also shows the error that the form state holds under its path.
  assert.equal(view.find("FieldError").props.path, "");

  type(view, "");
  assert.equal(view.state.value, null);
  assert.deepEqual(alerts(view), []);
});

test("a click or the down arrow opens the calendar", async () => {
  for (const act of [open, (view) => view.find("input").props.onKeyDown({ key: "ArrowDown" })]) {
    const view = await mountDate("dayOnly");
    assert.equal(view.find(DayPicker), undefined);
    assert.equal(byClass(view, "calendar"), undefined);
    assert.equal(view.find("input").props.role, "combobox");
    assert.equal(view.find("input").props["aria-haspopup"], "dialog");
    assert.equal(view.find("input").props["aria-expanded"], false);
    assert.equal(view.find("input").props["aria-controls"], undefined);

    view.find("input").props.onKeyDown({ key: "ArrowUp" });
    assert.equal(view.find(DayPicker), undefined);

    act(view);
    assert.ok(view.find(DayPicker));
    assert.equal(view.find("input").props["aria-expanded"], true);
    assert.equal(byClass(view, "calendar").props.role, "dialog");
    assert.equal(byClass(view, "calendar").props["aria-label"], messages.fa["ui.calendar"]);
    assert.equal(byClass(view, "calendar").props.id, view.find("input").props["aria-controls"]);
  }
});

// Puts the input at `top` in the window and hands over the box that the page shows for the open calendar, 400 px high and
// 8 px below the input. `around` are the tops of the scroll boxes around the field, the nearest first. Returns the side on
// which the calendar then stands.
const showCalendar = (view, top, { innerHeight = 900, position = "absolute", around = [] } = {}) => {
  window.innerHeight = innerHeight;
  globalThis.getComputedStyle = ({ overflowY = "visible" }) => ({ position, overflowY });
  // Between the boxes stand elements that do not scroll.
  const parentElement = around.reduceRight((parent, boxTop) => ({
    parentElement: { overflowY: "auto", parentElement: parent, getBoundingClientRect: () => ({ top: boxTop }) },
    getBoundingClientRect: () => ({ top: top - 20 }),
  }), null);
  const bottom = top + 40;
  view.find("input").props.ref.current = { focus: () => {}, parentElement, getBoundingClientRect: () => ({ top, bottom }) };
  byClass(view, "calendar").props.ref({ getBoundingClientRect: () => ({ top: bottom + 8, bottom: bottom + 408 }) });
  const { style, "data-side": side } = byClass(view, "calendar").props;
  assert.deepEqual([style.insetBlockStart, style.insetBlockEnd], side === "above" ? [undefined, "100%"] : ["100%", undefined]);

  return side;
};

test("the calendar opens below the input when it fits there, otherwise above", async () => {
  for (const [top, side, room] of [
    [100, "below", "below"],
    [452, "below", "just enough below, with the space of the consumer"],
    [453, "above", "one pixel too little below"],
    [860, "above", "none below"],
  ]) {
    const view = await mountDate("dayOnly");
    open(view);
    assert.equal(showCalendar(view, top), side, room);
  }
});

test("a calendar that fits on no side opens below, where the page can scroll to it", async () => {
  // It needs 408 px. In this window there is more room above in every row.
  for (const [top, side] of [[300, "below"], [407, "below"], [408, "above"]]) {
    const view = await mountDate("dayOnly");
    open(view);
    assert.equal(showCalendar(view, top, { innerHeight: 500 }), side);
  }
});

test("a scroll box around the field, like the sidebar of a document, limits the room above", async () => {
  // The calendar needs 408 px, and there is none below.
  for (const [top, around, side] of [
    [520, [112], "above"],
    [519, [112], "below"],
    // Scrolled away over the edge of the window, which then is the limit.
    [408, [-300], "above"],
    [407, [-300], "below"],
    // A box inside another one: the outer one cuts the calendar off as well.
    [519, [-300, 112], "below"],
  ]) {
    const view = await mountDate("dayOnly");
    open(view);
    assert.equal(showCalendar(view, top, { innerHeight: 600, around }), side, `${top} in ${around}`);
  }
});

test("a calendar is closed when the field was read-only for a moment", async () => {
  const view = await mountDate("dayOnly");
  open(view);
  assert.ok(view.find(DayPicker));
  view.props.readOnly = true;
  assert.ok(byClass(view, "text"));
  view.props.readOnly = false;
  assert.equal(view.find(DayPicker), undefined);
  assert.equal(view.find("input").props["aria-expanded"], false);
});

test("a calendar that opens again looks for its place again", async () => {
  const view = await mountDate("dayOnly");
  open(view);
  assert.equal(showCalendar(view, 800), "above");
  // A further click on the input or another month changes nothing.
  open(view);
  view.find(DayPicker).props.onMonthChange(new Date(2025, 11, 22, 12));
  assert.equal(byClass(view, "calendar").props["data-side"], "above");

  document.dispatchEvent(new Event("pointerdown"));
  open(view);
  // The box is measured below the input, whatever side it had before.
  assert.equal(byClass(view, "calendar").props["data-side"], "below");
  assert.equal(showCalendar(view, 100), "below");
});

test("a calendar in the flow of the page always stands below the input", async () => {
  const view = await mountDate("dayOnly");
  open(view);
  assert.equal(showCalendar(view, 800, { position: "static" }), "below");
});

test("every month has the same height, so the arrows of a calendar above the input stay under the pointer", async () => {
  const view = await mountDate("dayOnly");
  open(view);
  assert.equal(view.find(DayPicker).props.fixedWeeks, true);
});

test("a time has no calendar", async () => {
  const view = await mountDate("timeOnly");
  for (const name of ["role", "aria-haspopup", "aria-expanded", "aria-controls"]) {
    assert.equal(view.find("input").props[name], undefined);
  }
  view.find("input").props.onClick?.();
  view.find("input").props.onKeyDown?.({ key: "ArrowDown" });
  assert.equal(view.find(DayPicker), undefined);
});

test("a chosen day sets the value, closes the calendar and gives the focus back", async () => {
  const view = await mountDate("dayAndTime");
  let focused = 0;
  view.find("input").props.ref.current = { focus: () => { focused += 1; } };
  open(view);
  // Without `required` a second click on the chosen day clears the date.
  assert.equal(view.find(DayPicker).props.required, true);

  chooseDay(view);
  assert.equal(view.state.value, "2025-09-25T06:45:00.000Z");
  assert.equal(view.find(DayPicker), undefined);
  assert.equal(focused, 1);
});

test("the next clicks of a double click on the input leave the calendar and the focus alone", async () => {
  // The calendar touches the input, so the pointer can cross the edge between two clicks.
  const view = await mountDate("dayAndTime");
  open(view);
  for (const detail of [2, 3]) {
    assert.deepEqual(clickDay(view, detail), { focuses: false, reachesDay: false });
    assert.equal(view.state.value, stored);
    assert.ok(view.find(DayPicker));
  }
  // A new click chooses at once. So does the second click of a new double click, for example on a month arrow.
  assert.deepEqual(clickDay(view, 1), { focuses: true, reachesDay: true });
  assert.equal(view.state.value, "2025-09-25T06:45:00.000Z");
  open(view);
  byClass(view, "calendar").props.onMouseDown({ detail: 1 });
  assert.deepEqual(clickDay(view, 2), { focuses: true, reachesDay: true });
});

// Sends a mouse event to the window in the capture phase. Returns whether the page under the calendar gets it.
const reachesPage = (type, detail) => {
  const event = Object.defineProperties(new Event(type, { cancelable: true }), { detail: { value: detail } });
  let stopped = false;
  event.stopImmediatePropagation = () => { stopped = true; };
  window.dispatchEvent(event);
  // A checkbox changes and a field takes the focus even when nothing listens.
  assert.equal(event.defaultPrevented, stopped);

  return !stopped;
};
const reaching = (...details) => details.flatMap((detail) => [reachesPage("mousedown", detail), reachesPage("click", detail)]);

test("the next clicks of a double or triple click on a day do not reach the page under the calendar", async () => {
  const view = await mountDate("dayOnly");
  assert.deepEqual(reaching(1, 2), [true, true, true, true]);
  open(view);
  const listeners = mock.method(window, "addEventListener");
  chooseDay(view);
  assert.equal(view.find(DayPicker), undefined);
  // Without the capture phase a handler on the way would come first.
  const added = listeners.mock.calls.map((call) => [call.arguments[0], call.arguments[2]]);
  assert.deepEqual(added.filter(([type]) => type !== "keydown"), [["mousedown", { capture: true }], ["click", { capture: true }]]);
  assert.deepEqual(reaching(2, 3), [false, false, false, false]);
  // A click from a key or a script is none of them, and does not end them.
  assert.equal(reachesPage("click", 0), true);
  assert.equal(reachesPage("click", 4), false);

  view.all();
  assert.deepEqual(reaching(1), [true, true]);
  view.all();
  assert.deepEqual(reaching(2), [true, true]);
});

test("after a choice by touch, a key or assistive technology every click reaches the page", async () => {
  for (const [pointerType, detail] of [["touch", 1], [undefined, 0]]) {
    const view = await mountDate("dayOnly");
    open(view);
    if (pointerType) byClass(view, "calendar").props.onPointerDown({ pointerType });
    chooseDay(view, detail);
    view.all();
    assert.deepEqual(reaching(2), [true, true]);
  }
});

test("a field that goes away stops listening for clicks", async () => {
  const view = await mountDate("dayOnly");
  open(view);
  chooseDay(view);
  view.all();
  view.unmount();
  assert.deepEqual(reaching(2), [true, true]);
});

test("a click without a pointer, from a key or assistive technology, chooses a day at once", async () => {
  const view = await mountDate("dayAndTime");
  open(view);
  assert.equal(clickDay(view, 0).reachesDay, true);
  assert.equal(view.state.value, "2025-09-25T06:45:00.000Z");
});

test("a touch in an earlier calendar does not count for the next one", async () => {
  const view = await mountDate("dayOnly");
  const focused = [];
  view.find("input").props.ref.current = { focus: () => { focused.push("input"); } };
  byClass(view, "control").props.ref.current = { focus: () => { focused.push("control"); } };
  open(view);
  byClass(view, "calendar").props.onPointerDown({ pointerType: "touch" });
  chooseDay(view);
  open(view);
  clickDay(view, 0);
  assert.deepEqual(focused, ["control", "input"]);
});

test("a day chosen with a finger leaves the input without the focus, so a phone keeps its keyboard closed", async () => {
  const press = (pointerType) => (calendar) => calendar.onPointerDown({ pointerType });
  const key = (calendar) => calendar.onKeyDown({ key: "Enter" });
  for (const [actions, expected] of [
    [[press("touch")], "control"],
    [[press("mouse")], "input"],
    [[press("pen")], "input"],
    [[key], "input"],
    // A laptop with a touch screen: the last action chose the day.
    [[press("touch"), press("mouse")], "input"],
    [[press("touch"), key], "input"],
    [[key, press("touch")], "control"],
  ]) {
    const view = await mountDate("dayOnly");
    const focused = [];
    view.find("input").props.ref.current = { focus: () => { focused.push("input"); } };
    byClass(view, "control").props.ref.current = { focus: () => { focused.push("control"); } };
    open(view);
    for (const act of actions) act(byClass(view, "calendar").props);
    chooseDay(view);
    assert.deepEqual(focused, [expected]);
    assert.equal(view.find(DayPicker), undefined);
    assert.equal(byClass(view, "control").props.tabIndex, -1);
    assert.equal(byClass(view, "control").props.style.outline, "none");
  }
});

test("Escape closes only an open calendar, before the focus trap of a drawer sees the key", async () => {
  const view = await mountDate("dayOnly");
  const inside = {};
  const trapped = [];
  let focused = 0;
  // `focus-trap` listens here, before every handler of React. On Escape it lets the focus out of the drawer.
  document.addEventListener("keydown", (event) => { trapped.push(event.key); }, true);
  const capture = mock.method(window, "addEventListener");
  view.find("input").props.ref.current = { focus: () => { focused += 1; } };
  byClass(view, "control").props.ref.current = { contains: (target) => target === inside };

  pressKey("Escape", inside);
  assert.deepEqual(trapped.splice(0), ["Escape"]);

  open(view);
  assert.ok(view.find(DayPicker));
  // Without the capture phase the window would come after the document.
  assert.deepEqual(capture.mock.calls[0].arguments[2], { capture: true });
  pressKey("Tab", inside);
  pressKey("Escape", {});
  assert.deepEqual(trapped.splice(0), ["Tab", "Escape"]);
  assert.ok(view.find(DayPicker));

  pressKey("Escape", inside);
  assert.deepEqual(trapped, []);
  assert.equal(view.find(DayPicker), undefined);
  assert.equal(focused, 1);

  pressKey("Escape", inside);
  assert.deepEqual(trapped, ["Escape"]);
  assert.equal(focused, 1);
});

test("a click on an empty part of the calendar keeps the focus inside, so Escape still reaches it", async () => {
  const view = await mountDate("dayOnly");
  open(view);
  assert.equal(byClass(view, "calendar").props.tabIndex, -1);
  assert.equal(byClass(view, "calendar").props.style.outline, "none");
});

test("an open calendar follows the last readable date, and the arrows between two dates", async () => {
  const view = await mountDate("dayAndTime");
  const month = () => { const { year, month } = jalali(view.find(DayPicker).props.month); return [year, month]; };
  const browse = () => view.find(DayPicker).props.onMonthChange(new Date(2025, 11, 22, 12));
  open(view);
  assert.deepEqual(month(), [1404, 7]);

  browse();
  assert.deepEqual(month(), [1404, 10]);
  open(view); // A second click on the input does not start over.
  assert.deepEqual(month(), [1404, 10]);
  type(view, "1403/02");
  assert.deepEqual(month(), [1404, 10]);

  type(view, "1403/02/15 08:00");
  assert.deepEqual(month(), [1403, 2]);
  type(view, "1403/02/15 08:");
  assert.deepEqual(month(), [1403, 2]);

  browse();
  type(view, "1403/03/15 08:00");
  type(view, "1403/02/15 08:00");
  assert.deepEqual(month(), [1403, 2]);

  browse();
  view.state.value = stored; // The form can also change the value.
  assert.deepEqual(month(), [1404, 7]);
});

test("a calendar that opens again starts at the date", async () => {
  const view = await mountDate("dayOnly");
  open(view);
  view.find(DayPicker).props.onMonthChange(new Date(2025, 11, 22, 12));
  document.dispatchEvent(new Event("pointerdown"));
  assert.equal(view.find(DayPicker), undefined);
  open(view);
  assert.deepEqual(jalali(view.find(DayPicker).props.month), { year: 1404, month: 7, day: 2 });
});

test("a pointer or the focus outside closes the calendar", async () => {
  for (const name of ["pointerdown", "focusin"]) {
    const view = await mountDate("dayOnly");
    let inside = true;
    byClass(view, "control").props.ref.current = { contains: () => inside };
    open(view);
    assert.ok(view.find(DayPicker));

    document.dispatchEvent(new Event(name));
    assert.ok(view.find(DayPicker));

    inside = false;
    document.dispatchEvent(new Event(name));
    assert.equal(view.find(DayPicker), undefined);
  }
});

test("the calendar ends with Esfand of the last offered year", async () => {
  const lastMonth = async (state, props) => {
    const view = await mountDate("dayOnly", state, props);
    open(view);

    return jalali(view.find(DayPicker).props.endMonth);
  };
  const { year } = toJalali(new Date(), { timeZone: "Asia/Tehran" });

  assert.deepEqual(await lastMonth(), { year, month: 12, day: 1 });
  assert.deepEqual(await lastMonth({ value: null }, { calendarYearsAhead: 1 }), { year: year + 1, month: 12, day: 1 });
  // A later stored date stays reachable.
  assert.deepEqual(await lastMonth({ value: "2050-01-01T08:30:00.000Z" }, { calendarYearsAhead: 1 }), { year: 1428, month: 10, day: 1 });
});

test("a read-only date is plain text", async () => {
  const display = { digits: "persian", dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" };
  const view = await mountDate("dayAndTime", {}, { display, readOnly: true });
  assert.equal(byClass(view, "text").props.children, "۲ مهر ۱۴۰۴، ۱۰:۱۵");
  for (const type of ["input", "button", DayPicker]) assert.equal(view.find(type), undefined);

  const empty = await mountDate("dayAndTime", { value: null }, { display, readOnly: true });
  assert.equal(byClass(empty, "text").props.children, "—");
});

test("a date that the config makes read-only is plain text", async () => {
  // Payload passes only the lock from the permissions as a prop, a consumer can pass it as well.
  for (const readOnly of [undefined, false, true]) {
    const view = await mountDate("dayOnly", {}, { field: { name: "startsAt", admin: { readOnly: true } }, readOnly });
    assert.ok(byClass(view, "text"));
    for (const type of ["input", "button"]) assert.equal(view.find(type), undefined);
  }
});

test("a field that waits for a save keeps its input", async () => {
  const view = await mountDate("dayAndTime", { field: { disabled: true } });
  assert.equal(view.find("input").props.readOnly, true);
  assert.equal(view.find("input").props.value, "1404/07/02 10:15");
  assert.equal(byClass(view, "text"), undefined);

  open(view);
  assert.equal(view.find(DayPicker), undefined);
});

test("the clear button empties the date, keeps the focus in the field and says what it clears", async () => {
  const label = { fa: "تاریخ شروع", en: "Start date" };
  for (const [language, name] of [["fa", "پاک کردن تاریخ شروع"], ["en", "Clear Start date"], ["fa-IR", "پاک کردن تاریخ شروع"], ["en-US", "Clear Start date"]]) {
    const view = await mountDate("dayOnly", { language }, { field: { name: "startsAt", label } });
    let focused = 0;
    view.find("input").props.ref.current = { focus: () => { focused += 1; } };
    assert.equal(byClass(view, "clear").props["aria-label"], name);
    assert.equal(byClass(view, "clear").props.children, messages[language.slice(0, 2)]["ui.clear"]);

    byClass(view, "clear").props.onClick();
    assert.equal(view.state.value, null);
    assert.equal(byClass(view, "clear"), undefined);
    assert.equal(focused, 1);
    assert.equal(view.find(DayPicker), undefined);
  }
  assert.equal(byClass(await mountDate("dayOnly"), "clear").props["aria-label"], undefined);
});

test("after a remount the input shows a word of the Admin's language", async () => {
  for (const [language, word] of [["fa", UNREADABLE_ENTRY], ["en", "Unreadable"]]) {
    const view = await mountDate("dayOnly", { value: UNREADABLE_ENTRY, language });
    assert.equal(view.find("input").props.value, word);
    assert.equal(view.state.value, UNREADABLE_ENTRY);
  }
});
