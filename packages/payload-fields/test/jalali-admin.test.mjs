import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { gregorianToJalali, toJalali } from "@nexload-sdk/persian/date";
import { DayPicker } from "@daypicker/persian";

import { messages } from "../dist/i18n/messages.js";
import { UNREADABLE_ENTRY } from "../dist/index.js";
import { importSource, mountAdmin, renderAdmin } from "./admin-harness.mjs";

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
const settled = () => new Promise((resolve) => { setTimeout(resolve); });
// Puts the focus on `target` in the field or, without one, somewhere else on the page.
const placeFocus = (view, target) => {
  document.activeElement = target ?? {};
  view.all()[0].props.ref.current = { contains: (element) => element === target };
};
const leaveInput = async (view, target) => {
  view.find("input").props.onBlur();
  placeFocus(view, target);
  document.dispatchEvent(new Event("focusout"));
  await settled();
};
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

  await leaveInput(view);
  assert.equal(view.find("input").props.value, "1404/07");
  assert.deepEqual(alerts(view), [messages.fa["date.invalid"]]);

  open(view);
  chooseDay(view);
  assert.equal(view.state.value, "2025-09-25T06:45:00.000Z");
  assert.equal(view.find("input").props.value, "1404/07/03 10:15");
  assert.deepEqual(alerts(view), []);
});

test("a Gregorian date is not read as a Jalali one, like on the server", async () => {
  for (const day of ["2025/09/24", "2025-09-24", "۲۰۲۵/۰۹/۲۴", "1199/12/29", "1600/01/01"]) {
    for (const [appearance, text] of [["dayOnly", day], ["monthOnly", day], ["dayAndTime", `${day} 10:00`]]) {
      const view = await mountDate(appearance);
      type(view, text);
      assert.deepEqual(view.state.sent, [UNREADABLE_ENTRY], `${appearance} ${text}`);
      await leaveInput(view);
      assert.deepEqual([alerts(view), view.find("input").props.value], [[messages.fa["date.invalid"]], text]);
    }
  }
  for (const [text, value] of [["1200/01/01", "1821-03-21T08:34:16.000Z"], ["1599/12/29", "2221-03-20T08:30:00.000Z"]]) {
    const view = await mountDate("dayOnly");
    type(view, text);
    assert.deepEqual(view.state.sent, [value]);
  }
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

test("the message waits while a date is only unfinished, because it moves the input", async () => {
  const view = await mountDate("dayOnly");
  const invalid = () => [alerts(view).length, view.find("input").props["aria-invalid"], view.find("input").props["aria-describedby"]];
  for (const text of ["1", "1404/", "1404/07", "1404-07", "۱۴۰۴/۰۷", "1404/13/01"]) {
    type(view, text);
    assert.deepEqual(invalid(), [0, false, undefined], text);
    assert.equal(view.state.value, UNREADABLE_ENTRY);
  }
  await leaveInput(view);
  assert.deepEqual(invalid(), [1, true, "field-startsAt-invalid"]);
  // A named mistake stays named until it is gone.
  type(view, "1404/1");
  assert.equal(alerts(view).length, 1);
  type(view, "1404/1/1");
  assert.equal(alerts(view).length, 0);
  type(view, "1404/1/");
  assert.equal(alerts(view).length, 0);

  type(view, "tomorrow");
  assert.equal(alerts(view).length, 1, "no date can begin like this");
  type(view, "1404/1/1");
  type(view, "1404/1/");
  view.state.field = { showError: true };
  assert.equal(alerts(view).length, 1, "a refused save names it, also while the input has the focus");
});

test("no message while the focus moves inside the field, because it would push the pressed day or button away", async () => {
  const inside = {};
  const view = await mountDate("dayOnly");
  open(view);
  type(view, "1404/07");
  await leaveInput(view, inside);
  assert.deepEqual(alerts(view), []);
  assert.equal(view.state.value, UNREADABLE_ENTRY);

  chooseDay(view);
  assert.equal(view.find("input").props.value, "1404/07/03");
  await leaveInput(view);
  assert.deepEqual(alerts(view), []);

  // The focus leaves the field from the calendar.
  type(view, "1404/07");
  await leaveInput(view, inside);
  assert.deepEqual(alerts(view), []);
  placeFocus(view);
  document.dispatchEvent(new Event("focusout"));
  await settled();
  assert.deepEqual(alerts(view), [messages.fa["date.invalid"]]);
});

test("the message waits for the end of a press, so the pressed button keeps its click", async () => {
  // Safari gives no focus to a pressed button, so the field cannot tell the clear button from the rest of the page.
  const pressed = async () => {
    const view = await mountDate("dayOnly");
    type(view, "1404/07");
    const clear = byClass(view, "clear").props.onClick;
    placeFocus(view);
    window.dispatchEvent(new Event("pointerdown"));
    document.dispatchEvent(new Event("focusout"));
    await settled();

    return { view, clear };
  };
  assert.deepEqual(alerts((await pressed()).view), [], "pressed");

  for (const release of ["pointerup", "pointercancel"]) {
    const { view } = await pressed();
    window.dispatchEvent(new Event(release));
    await settled();
    assert.deepEqual(alerts(view), [messages.fa["date.invalid"]], release);
  }

  // The click comes right after the release.
  const { view: released } = await pressed();
  window.dispatchEvent(new Event("pointerup"));
  assert.deepEqual(alerts(released), []);

  const { view, clear } = await pressed();
  window.dispatchEvent(new Event("pointerup"));
  clear();
  await settled();
  assert.equal(view.state.value, null);
  assert.deepEqual(alerts(view), []);
});

test("a press outside that closes the calendar brings the message, also when the focus vanished with the calendar", async () => {
  const view = await mountDate("dayOnly");
  byClass(view, "control").props.ref.current = { contains: () => false };
  open(view);
  type(view, "1404/07");
  assert.ok(view.find(DayPicker));
  // The browser sends no event when the focused element is taken away.
  placeFocus(view);
  window.dispatchEvent(new Event("pointerdown"));
  document.dispatchEvent(new Event("pointerdown"));
  window.dispatchEvent(new Event("pointerup"));
  await settled();
  assert.equal(view.find(DayPicker), undefined);
  assert.deepEqual(alerts(view), [messages.fa["date.invalid"]]);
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

test("the text stays while the form hands the older date back one render late", async () => {
  const display = { digits: "persian", timeZone: "Asia/Tehran" };
  const view = await mountDate("dayOnly", { value: "2026-01-01T08:30:00.000Z", lateValue: true }, { display });
  const shown = () => view.find("input").props.value;
  assert.equal(shown(), "۱۴۰۴/۱۰/۱۱");

  // The year is selected, and 1403 is typed over it.
  for (const text of ["1/۱۰/۱۱", "14/۱۰/۱۱", "140/۱۰/۱۱", "1403/۱۰/۱۱"]) {
    view.all().find((element) => element.type === "input").props.onChange({ target: { value: text } });
    for (let render = 0; render < 4; render += 1) assert.equal(shown(), text, `render ${render}`);
  }
  assert.equal(view.state.value, "2024-12-31T08:30:00.000Z");
  view.find("input").props.onBlur();
  assert.equal(shown(), "۱۴۰۳/۱۰/۱۱");
});

test("an empty input stays empty while the form still holds the date", async () => {
  const view = await mountDate("dayOnly", { lateValue: true });
  for (const text of ["", " "]) {
    view.all().find((element) => element.type === "input").props.onChange({ target: { value: text } });
    for (let render = 0; render < 3; render += 1) assert.equal(view.find("input").props.value, text);
  }
  assert.equal(view.state.value, null);
  view.find("input").props.onBlur();
  assert.equal(view.find("input").props.value, "");
});

test("a chosen day shows at once while the form still holds the text of before", async () => {
  const view = await mountDate("dayOnly", { lateValue: true });
  type(view, "1404/07");
  view.all();
  open(view);
  view.all().find((element) => element.type === DayPicker).props.onSelect(new Date(2025, 8, 25, 12), undefined, {}, { detail: 1 });
  for (let render = 0; render < 3; render += 1) assert.equal(view.find("input").props.value, "1404/07/03");
  assert.equal(view.state.value, "2025-09-25T08:30:00.000Z");
});

test("an answer with the same instant keeps the typed text, another date replaces it", async () => {
  const view = await mountDate("dayOnly", { value: null });
  type(view, "1404/7/2");
  const sent = view.state.value;
  assert.equal(sent, "2025-09-24T08:30:00.000Z");
  for (const answer of [sent, sent.replace(".000Z", "Z"), "2025-09-24T12:00:00.000+03:30"]) {
    view.state.value = answer;
    assert.equal(view.find("input").props.value, "1404/7/2", answer);
  }
  view.state.value = "2025-09-25T08:30:00.000Z";
  assert.equal(view.find("input").props.value, "1404/07/03");
  view.state.value = sent;
  assert.equal(view.find("input").props.value, "1404/07/02", "a dropped draft does not come back");
});

test("the input follows the direction of the panel and the box takes the layout of the config", async () => {
  const admin = { className: "narrow", width: "50%", style: { marginBlockStart: 4 } };
  const view = await mountDate("dayAndTime", {}, { field: { name: "startsAt", admin } });
  assert.equal("dir" in view.find("input").props, false);
  const html = await renderAdmin("jalali-date-field", "JalaliDateFieldComponent", view.props, { value: stored });
  assert.match(html, /^<div class="field-type jalali-date-field narrow" style="margin-block-start:4px;--field-width:50%">/);
  assert.doesNotMatch(html, /dir="ltr"/);
});

test("the placeholder of the config wins over an example in the digits of the field", async () => {
  const placeholder = async (appearance, { digits = "persian", language = "fa", own } = {}) => {
    const view = await mountDate(appearance, { value: null, language }, { display: { digits }, field: { name: "startsAt", admin: { placeholder: own } } });

    return view.find("input").props.placeholder;
  };
  assert.equal(await placeholder("dayOnly"), "۱۴۰۵/۰۱/۳۱");
  assert.equal(await placeholder("monthOnly"), "۱۴۰۵/۰۱/۳۱");
  assert.equal(await placeholder("dayAndTime"), "۱۴۰۵/۰۱/۳۱ ۱۴:۳۰");
  assert.equal(await placeholder("timeOnly"), "۱۴:۳۰");
  assert.equal(await placeholder("dayAndTime", { digits: "latin" }), "1405/01/31 14:30");
  assert.equal(await placeholder("dayAndTime", { language: "en" }), "1405/01/31 14:30");
  assert.equal(await placeholder("dayOnly", { own: "تاریخ تولد" }), "تاریخ تولد");
  assert.equal(await placeholder("dayOnly", { language: "en", own: { fa: "تاریخ تولد", en: "Date of birth" } }), "Date of birth");
});

test("the message of an unreadable date stands between the label and the input", async () => {
  const props = { appearance: "dayOnly", display: { digits: "latin" }, field: { name: "startsAt" }, path: "event.startsAt" };
  const html = await renderAdmin("jalali-date-field", "JalaliDateFieldComponent", props, { value: UNREADABLE_ENTRY });
  const id = "field-event__startsAt-invalid";
  assert.match(html, new RegExp(`^<div class="field-type jalali-date-field error"[^>]*><p class="jalali-date-field__error" id="${id}" role="alert">[^<]+</p><div class="jalali-date-field__control"`));
  assert.match(html, new RegExp(`<input aria-describedby="${id}"`));
});

const { calendarRange } = await importSource("admin/_jalali-calendar.tsx", { "@payloadcms/ui": "data:text/javascript,export const useTranslation = undefined;" });
const rangeOf = (dates) => {
  const instants = Object.fromEntries(Object.entries(dates).filter(([name]) => name !== "yearsAhead").map(([name, iso]) => [name, iso && new Date(iso)]));
  const range = calendarRange({ today: new Date("2026-04-20T08:30:00.000Z"), value: null, yearsAhead: 0, timeZone: "Asia/Tehran", ...dates, ...instants });

  // The offered months, and the day that the calendar shows first.
  return Object.values(range).map(jalali).map(({ year, month, day }, index) => index < 2 ? `${year}/${month}` : `${year}/${month}/${day}`);
};

test("the calendar offers the months that min and max allow", () => {
  // Today is 1405/01/31.
  assert.deepEqual(rangeOf({}), ["1305/1", "1405/12", "1405/1/31"]);
  assert.deepEqual(rangeOf({ yearsAhead: 2 }), ["1305/1", "1407/12", "1405/1/31"]);
  // 1404/07/02, 1403/02/15 and 1407/03/01.
  const [mehr, ordibehesht, khordad] = ["2025-09-24T20:29:59.999Z", "2024-05-03T20:30:00.000Z", "2028-05-20T20:30:00.000Z"];
  assert.deepEqual(rangeOf({ max: mehr }), ["1304/1", "1404/7", "1404/7/1"]);
  assert.deepEqual(rangeOf({ min: ordibehesht }), ["1403/2", "1405/12", "1405/1/31"]);
  assert.deepEqual(rangeOf({ min: ordibehesht, max: mehr }), ["1403/2", "1404/7", "1404/7/1"]);
  assert.deepEqual(rangeOf({ min: khordad }), ["1407/3", "1407/12", "1407/3/1"]);
  assert.deepEqual(rangeOf({ min: khordad, max: khordad }), ["1407/3", "1407/3", "1407/3/1"]);
  // The offered years stay a limit, as the option says.
  assert.deepEqual(rangeOf({ max: khordad }), ["1305/1", "1405/12", "1405/1/31"]);
  assert.deepEqual(rangeOf({ max: khordad, yearsAhead: 5 }), ["1305/1", "1407/3", "1405/1/31"]);
});

test("a stored date stays reachable outside the offered months", () => {
  const max = "2025-09-24T20:29:59.999Z";
  assert.deepEqual(rangeOf({ max, value: "2025-12-01T08:30:00.000Z" }), ["1304/1", "1404/9", "1404/9/10"]);
  assert.deepEqual(rangeOf({ min: max, value: "2025-04-01T08:30:00.000Z" }), ["1404/1", "1405/12", "1404/1/12"]);
  assert.deepEqual(rangeOf({ value: "2050-01-01T08:30:00.000Z" }), ["1305/1", "1428/10", "1428/10/12"]);
  assert.deepEqual(rangeOf({ value: "1900-01-01T08:30:00.000Z" }), ["1278/10", "1405/12", "1278/10/11"]);
});

test("a bound outside the Jalali calendar does not limit the calendar", () => {
  assert.deepEqual(rangeOf({ min: "0001-01-01T00:00:00.000Z", max: "9999-12-31T00:00:00.000Z" }), ["1305/1", "1405/12", "1405/1/31"]);
});

test("the calendar refuses the days that the save refuses", async () => {
  const disabled = async (appearance, bounds, timeZone = "Asia/Tehran") => {
    const view = await mountDate(appearance, {}, { ...bounds, timeZone });
    open(view);

    return view.find(DayPicker).props.disabled;
  };
  const days = (matchers) => matchers.map((matcher) => Object.entries(matcher).map(([side, date]) => {
    const { year, month, day } = jalali(date);

    return `${side} ${year}/${month}/${day}`;
  }).join());
  // 1404/07/02 00:00 and the end of 1404/08/10 in Tehran.
  const min = "2025-09-23T20:30:00.000Z";
  const max = "2025-11-01T20:29:59.999Z";
  assert.deepEqual(days(await disabled("dayOnly", { min, max })), ["before 1404/7/2", "after 1404/8/10"]);
  assert.deepEqual(days(await disabled("dayAndTime", { min })), ["before 1404/7/2"]);
  assert.deepEqual(days(await disabled("dayOnly", { max })), ["after 1404/8/10"]);
  // The same instants are other days in UTC.
  assert.deepEqual(days(await disabled("dayOnly", { min, max }, "UTC")), ["before 1404/7/1", "after 1404/8/10"]);
  // Each day of a month stands for that month.
  assert.deepEqual(days(await disabled("monthOnly", { min, max })), ["before 1404/7/1", "after 1404/8/30"]);
  assert.deepEqual(await disabled("dayOnly", {}), undefined);
});

test("a calendar that is open when the form locks takes no choice until the lock ends", async () => {
  const view = await mountDate("dayOnly");
  open(view);
  view.state.field = { disabled: true };
  assert.equal(view.find(DayPicker).props.disabled, true);
  assert.equal(view.find(DayPicker).props.onSelect, undefined);
  view.state.field = {};
  assert.equal(view.find(DayPicker).props.disabled, undefined);
  chooseDay(view);
  assert.equal(view.state.value, "2025-09-25T08:30:00.000Z");
});

test("the clear button stays, disabled, while the form waits", async () => {
  const view = await mountDate("dayOnly", { field: { disabled: true } });
  assert.equal(byClass(view, "clear").props.disabled, true);
  view.state.field = { disabled: false };
  assert.equal(byClass(view, "clear").props.disabled, false);
  for (const props of [{ readOnly: true }, { field: { name: "startsAt", admin: { readOnly: true } } }]) {
    assert.equal(byClass(await mountDate("dayOnly", {}, props), "clear"), undefined);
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
