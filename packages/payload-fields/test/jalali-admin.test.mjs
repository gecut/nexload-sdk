import assert from "node:assert/strict";
import test from "node:test";

import { DayPicker } from "react-day-picker/persian";

import { messages } from "../dist/i18n/messages.js";
import { UNREADABLE_ENTRY } from "../dist/index.js";
import { mountAdmin } from "./admin-harness.mjs";

const stored = "2025-09-24T06:45:00.000Z"; // 1404/07/02 10:15 in Tehran

const mountDate = (appearance, state = {}) => mountAdmin("jalali-date-field", "JalaliDateFieldComponent", {
  appearance,
  display: { digits: "latin", timeZone: "Asia/Tehran" },
  field: { name: "startsAt" },
  path: "startsAt",
}, { value: stored, ...state });

const type = (view, text) => view.find("input").props.onChange({ target: { value: text } });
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

  view.find(DayPicker).props.onSelect(new Date(2025, 8, 25, 12));
  assert.equal(view.state.value, "2025-09-25T06:45:00.000Z");
  assert.equal(view.find("input").props.value, "1404/07/03 10:15");
  assert.deepEqual(alerts(view), []);
});

test("the calendar keeps the last readable day", async () => {
  const view = await mountDate("dayAndTime");
  type(view, "1404/07/05 08:00");
  type(view, "1404/07/05 08:");
  assert.equal(view.state.value, UNREADABLE_ENTRY);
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
