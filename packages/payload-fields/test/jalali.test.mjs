import assert from "node:assert/strict";
import test from "node:test";

import { gregorianToJalali } from "@nexload-sdk/persian/date";
import { getDateLib } from "@daypicker/persian";

import {
  jalaliDateField,
  jalaliDateRangeField,
  toStoredJalaliInstant,
  withJalaliTimestamps,
} from "../dist/date/index.js";
import { dayEdge } from "../dist/date/date-text.js";
import { messages } from "../dist/i18n/messages.js";

const fa = { req: { i18n: { language: "fa" } } };

test("toStoredJalaliInstant is zone-stable", () => {
  assert.equal(toStoredJalaliInstant({ year: 1404, month: 7, day: 2 }, "dayOnly"), "2025-09-24T08:30:00.000Z");
  assert.equal(toStoredJalaliInstant({ year: 1404, month: 7, day: 20 }, "monthOnly"), "2025-09-23T08:30:00.000Z");
  assert.equal(toStoredJalaliInstant({ year: 1404, month: 7, day: 2, hour: 14, minute: 0 }, "dayAndTime"), "2025-09-24T10:30:00.000Z");
  assert.equal(toStoredJalaliInstant({ year: 1404, month: 7, day: 2 }, "dayOnly", "UTC"), "2025-09-24T12:00:00.000Z");
  assert.equal(toStoredJalaliInstant({ year: 1404, month: 7, day: 2 }, "dayOnly", "America/New_York"), "2025-09-24T16:00:00.000Z");
});

test("stores a picker-local day at Tehran noon on the first Jalali day of its month", () => {
  const selected = getDateLib().newDate(1403, 1, 15);
  const parts = gregorianToJalali(selected.getFullYear(), selected.getMonth() + 1, selected.getDate());
  assert.equal(toStoredJalaliInstant(parts, "monthOnly"), "2024-04-20T08:30:00.000Z");
});

test("min/max validation uses inclusive instant bounds", () => {
  const field = jalaliDateField({ name: "d", min: "2025-01-01T00:00:00.000Z", max: "2025-02-01T00:00:00.000Z" });
  assert.equal(field.validate("2024-12-31T00:00:00.000Z", fa), messages.fa["date.min"]);
  assert.equal(field.validate("2025-01-01T01:00:00+01:00", fa), true);
  assert.equal(field.validate("2025-02-01T00:00:00.000Z", fa), true);
  assert.equal(field.validate("2025-02-01T00:00:00.001Z", fa), messages.fa["date.max"]);
  assert.equal(field.validate("2025-02-30T00:00:00.000Z", fa), messages.fa["date.invalid"]);
});

test("range rejects an end before the start and accepts equal instants", () => {
  const row = jalaliDateRangeField();
  assert.equal(row.type, "row");
  assert.deepEqual(row.fields.map((field) => field.name), ["startsAt", "endsAt"]);
  const end = row.fields[1];
  const context = { ...fa, siblingData: { startsAt: "2025-02-01T00:00:00.000Z" } };
  assert.equal(end.validate("2025-01-01T00:00:00.000Z", context), messages.fa["dateRange.order"]);
  assert.equal(end.validate("2025-02-01T00:00:00.000Z", context), true);
  assert.equal(end.validate(null, context), true);
});

test("protects field keys and preserves component paths", () => {
  assert.throws(() => jalaliDateField({ name: "d", overrides: { name: "other" } }), /name is protected/);
  assert.throws(() => jalaliDateField({ name: "d", overrides: { type: "text" } }), /type is protected/);
  const field = jalaliDateField({ name: "d", timeZone: "UTC", overrides: { admin: { components: { Field: "other", Cell: "other" } } } });
  assert.equal(field.admin.components.Field.path, "@nexload-sdk/payload-fields/admin/jalali-date-field#JalaliDateFieldComponent");
  assert.equal(field.admin.components.Cell.path, "@nexload-sdk/payload-fields/admin/jalali-date-cell#JalaliDateCell");
  assert.equal(field.admin.components.Field.clientProps.timeZone, "UTC");
  assert.equal(field.admin.components.Cell.clientProps.display.timeZone, "UTC");
});

test("calendarYearsAhead reaches the Admin field only when it is set", () => {
  const clientProps = (field) => field.admin.components.Field.clientProps;
  assert.equal(clientProps(jalaliDateField({ name: "d", calendarYearsAhead: 2 })).calendarYearsAhead, 2);
  assert.deepEqual(
    jalaliDateRangeField({ calendarYearsAhead: 1 }).fields.map((field) => clientProps(field).calendarYearsAhead),
    [1, 1]
  );
  for (const field of [jalaliDateField({ name: "d" }), ...jalaliDateRangeField().fields]) {
    assert.equal("calendarYearsAhead" in clientProps(field), false);
  }
  for (const calendarYearsAhead of [-1, 1.5]) {
    assert.throws(() => jalaliDateField({ name: "d", calendarYearsAhead }), /calendarYearsAhead/);
  }
});

test("formats virtual timestamps in their display zone", () => {
  const [created] = withJalaliTimestamps([], {
    updatedAt: false,
    display: { dateStyle: "short", digits: "latin", timeZone: "UTC" },
  });
  assert.equal(created.name, "createdAtJalali");
  assert.equal(created.virtual, true);
  assert.equal(created.admin.readOnly, true);
  assert.equal(created.hooks.afterRead.at(-1)({
    siblingData: { createdAt: "2025-09-23T22:00:00.000Z" },
  }), "1404/07/01");
});


test("date and range validation tolerate missing request localization", () => {
  const field = jalaliDateField({ name: "date", required: true });
  assert.equal(field.validate(null, {}), messages.en.required);
  const end = jalaliDateRangeField().fields[1];
  assert.equal(end.validate("2025-01-01T00:00:00Z", { siblingData: { startsAt: "2025-01-02T00:00:00Z" } }), messages.en["dateRange.order"]);
});

const en = { req: { i18n: { language: "en" }, t: (key) => key }, path: ["d"] };
const saved = async (value, options = {}) => jalaliDateField({ name: "d", ...options }).hooks.beforeValidate.at(-1)({ ...en, value });

test("date text without an offset is stored in the time zone of the field", async () => {
  for (const [pickerAppearance, text, stored] of [
    ["dayOnly", "2025-09-24T23:30", "2025-09-24T08:30:00.000Z"],
    ["dayOnly", "2025-09-24T00:15:30.250", "2025-09-24T08:30:00.000Z"],
    ["dayOnly", "2025-09-24", "2025-09-24T08:30:00.000Z"],
    ["dayOnly", "۲۰۲۵-۰۹-۲۴", "2025-09-24T08:30:00.000Z"],
    ["dayOnly", "1404-07-02", "2025-09-24T08:30:00.000Z"],
    ["dayOnly", "۱۴۰۴-۰۷-۰۲", "2025-09-24T08:30:00.000Z"],
    ["dayOnly", "1404-7-2", "2025-09-24T08:30:00.000Z"],
    ["dayOnly", "1404/7/2", "2025-09-24T08:30:00.000Z"],
    ["monthOnly", "2025-10-10", "2025-09-23T08:30:00.000Z"],
    ["monthOnly", "1404-07-18", "2025-09-23T08:30:00.000Z"],
    ["dayAndTime", "2025-09-24T10:00", "2025-09-24T06:30:00.000Z"],
    ["dayAndTime", "2025-09-24T10:00:05.250", "2025-09-24T06:30:05.250Z"],
    ["dayAndTime", "2025-09-24", "2025-09-23T20:30:00.000Z"],
    ["dayAndTime", "1404-07-02", "2025-09-23T20:30:00.000Z"],
    ["dayAndTime", "1404/07/02 10:00", "2025-09-24T06:30:00.000Z"],
    ["timeOnly", "2025-09-24T10:00", "2025-09-24T06:30:00.000Z"],
  ]) {
    assert.equal(await saved(text, { pickerAppearance }), stored, `${pickerAppearance} ${text}`);
  }
  assert.equal(await saved("2025-09-24", { timeZone: "America/New_York" }), "2025-09-24T16:00:00.000Z");
  assert.equal(await saved("2025-09-24T10:00", { pickerAppearance: "dayAndTime", timeZone: "UTC" }), "2025-09-24T10:00:00.000Z");
});

test("only date text of a Jalali year with dashes and without a time is Jalali", async () => {
  const pickerAppearance = "dayAndTime";
  assert.equal(await saved("1200-01-01", { pickerAppearance, timeZone: "UTC" }), "1821-03-21T00:00:00.000Z");
  assert.equal(await saved("1599-01-01", { pickerAppearance, timeZone: "UTC" }), "2220-03-21T00:00:00.000Z");
  assert.equal(await saved("1199-01-01", { pickerAppearance, timeZone: "UTC" }), "1199-01-01T00:00:00.000Z");
  assert.equal(await saved("1600-01-01", { pickerAppearance, timeZone: "UTC" }), "1600-01-01T00:00:00.000Z");
  assert.equal(await saved("1404-07-02T10:00", { pickerAppearance, timeZone: "UTC" }), "1404-07-02T10:00:00.000Z");
});

test("a value that names its instant is stored as it is, and text that is no date is refused", async () => {
  const date = new Date();
  for (const pickerAppearance of ["dayOnly", "monthOnly", "dayAndTime", "timeOnly"]) {
    for (const value of ["2025-09-24T10:00:00.000Z", "2025-09-24T10:00:00+02:00", "1404-07-02T10:00:00.000Z", date]) {
      assert.equal(await saved(value, { pickerAppearance }), value);
    }
    // `new Date` cannot read an offset of only hours, and the database adapters use it.
    assert.equal(await saved("2025-09-24T10:00:00+02", { pickerAppearance }), "2025-09-24T08:00:00.000Z");
    for (const text of ["1404-13-01", "1404-07-31", "1404-07-02x", "1404/07-02", "1404-7-2 10:00", "1404/07/02 25:00", "2025-02-30", "2025-9-24", "2025/09/24", "2025/09/24 10:00", "1199/12/29", "1600/01/01", "garbage"]) {
      await assert.rejects(saved(text, { pickerAppearance }), (err) => {
        assert.deepEqual(err.data.errors.map((error) => error.message), [messages.en["date.invalid"]], text);

        return true;
      });
      assert.equal(jalaliDateField({ name: "d", pickerAppearance }).validate(text, en), messages.en["date.invalid"]);
    }
  }
});

test("a date outside the Jalali calendar keeps its instant in the time zone of the field", async () => {
  assert.equal(await saved("9999-12-31", { timeZone: "UTC" }), "9999-12-31T00:00:00.000Z");
  const field = jalaliDateField({ name: "d", min: "0500-01-01", max: "9999-12-31" });
  assert.equal(field.validate("2025-09-24", en), true);
});

test("a bound without a time covers the whole day, in Gregorian and in Jalali text", () => {
  const check = (options, value) => jalaliDateField({ name: "d", ...options }).validate(value, en);
  const tooLate = messages.en["date.max"];
  const tooEarly = messages.en["date.min"];

  for (const pickerAppearance of ["dayOnly", "dayAndTime"]) {
    for (const day of ["2025-09-24", "1404/07/02", "1404-07-02", "۱۴۰۴/۷/۲"]) {
      const max = { pickerAppearance, max: day };
      assert.equal(check(max, "2025-09-24T08:30:00.000Z"), true);
      assert.equal(check(max, "2025-09-24T20:29:59.999Z"), true);
      assert.equal(check(max, "2025-09-24T20:30:00.000Z"), tooLate);
      const min = { pickerAppearance, min: day };
      assert.equal(check(min, "2025-09-23T20:30:00.000Z"), true);
      assert.equal(check(min, "2025-09-23T20:29:59.999Z"), tooEarly);
    }
  }
  assert.equal(check({ min: "2025-09-24", max: "1404/07/02" }, "2025-09-24"), true);
});

test("a bound follows the picker: a whole month, a whole day or the exact minute", () => {
  const check = (options, value) => jalaliDateField({ name: "d", ...options }).validate(value, en);
  const tooLate = messages.en["date.max"];
  const tooEarly = messages.en["date.min"];

  const month = { pickerAppearance: "monthOnly", min: "1404/07/15", max: "1404/07/01" };
  assert.equal(check(month, "1404/07/01"), true);
  assert.equal(check(month, "2025-10-22T20:29:59.999Z"), true);
  assert.equal(check(month, "2025-10-22T20:30:00.000Z"), tooLate);
  assert.equal(check(month, "2025-09-22T20:29:59.999Z"), tooEarly);

  for (const max of ["1404/07/02 10:00", "2025-09-24T10:00", "2025-09-24T06:30:00.000Z"]) {
    assert.equal(check({ pickerAppearance: "dayAndTime", max }, "2025-09-24T06:30:00.000Z"), true);
    assert.equal(check({ pickerAppearance: "dayAndTime", max }, "2025-09-24T06:30:00.001Z"), tooLate);
  }
  // Without an offset a time says nothing about a field that stores only days.
  assert.equal(check({ max: "1404/07/02 10:00" }, "2025-09-24T08:30:00.000Z"), true);
});

test("the first and last millisecond of a day follow a change of the clocks", () => {
  // Until 1401 the clocks of Tehran went forward at the start of 2 Farvardin and back at the end of 30 Shahrivar.
  const edge = (day, side) => dayEdge(day, side, "dayOnly", "Asia/Tehran").toISOString();
  assert.equal(edge({ year: 1401, month: 1, day: 2 }, "start"), "2022-03-21T20:30:00.000Z");
  assert.equal(edge({ year: 1401, month: 1, day: 1 }, "end"), "2022-03-21T20:29:59.999Z");
  assert.equal(edge({ year: 1401, month: 6, day: 30 }, "end"), "2022-09-21T20:29:59.999Z");
  assert.equal(edge({ year: 1401, month: 6, day: 31 }, "start"), "2022-09-21T20:30:00.000Z");
  assert.equal(edge({ year: 1403, month: 12, day: 30 }, "end"), "2025-03-20T20:29:59.999Z");
  assert.equal(edge({ year: 3176, month: 12, day: 29 }, "end").slice(0, 4), "3798");
});

test("bounds that are no dates or in the wrong order throw when the field is made", () => {
  for (const options of [
    { min: "soon" }, { max: "1404/13/01" }, { min: "" }, { max: "1404/07", pickerAppearance: "monthOnly" },
    { min: "1404/07/03", max: "1404/07/02" }, { min: "2025-09-25", max: "1404/07/02" },
    // A configuration without type checks can hold any value.
    { min: null }, { max: null }, { max: 1758700800000 }, { min: {} },
  ]) {
    assert.throws(() => jalaliDateField({ name: "d", ...options }), /Invalid Jalali date bounds\./, JSON.stringify(options));
  }
});

test("a bound in the wrong form for its calendar throws, and never sets a limit in another age", () => {
  for (const pickerAppearance of ["dayOnly", "monthOnly", "dayAndTime"]) {
    for (const text of [
      "2025/09/24", "۲۰۲۵/۰۹/۲۴", "2025/09/24 10:00", "1199/12/29", "1600/01/01",
      "1404-07-02 10:00", "1404-07-02T10:00", "۱۴۰۴-۰۷-۰۲ ۱۰:۰۰", "1200-01-01 00:00", "1599-12-29 23:59",
    ]) {
      for (const side of ["min", "max"]) {
        assert.throws(() => jalaliDateField({ name: "d", pickerAppearance, [side]: text }), /Invalid Jalali date bounds\./, `${pickerAppearance} ${side} ${text}`);
      }
    }
  }
  const bounds = { min: "1200/01/01", max: "1599/12/29 23:59", pickerAppearance: "dayAndTime", timeZone: "UTC" };
  const { clientProps } = jalaliDateField({ name: "d", ...bounds }).admin.components.Field;
  assert.deepEqual([clientProps.min, clientProps.max], ["1821-03-21T00:00:00.000Z", "2221-03-20T23:59:00.000Z"]);
  // Text with an offset names its instant itself.
  assert.equal(jalaliDateField({ name: "d", min: "1404-07-02T10:00:00.000Z" }).validate("2025-09-24", en), true);
});

test("the Admin field gets the bounds as instants, only when they are set", () => {
  const clientProps = (options) => jalaliDateField({ name: "d", ...options }).admin.components.Field.clientProps;
  const both = clientProps({ min: "1404/07/02", max: "1404/07/02" });
  assert.equal(both.min, "2025-09-23T20:30:00.000Z");
  assert.equal(both.max, "2025-09-24T20:29:59.999Z");
  assert.deepEqual(["min" in clientProps({}), "max" in clientProps({})], [false, false]);
  assert.deepEqual(["min" in clientProps({ max: "1404/07/02" }), "max" in clientProps({ min: "1404/07/02" })], [false, false]);
});

test("a range compares date text in the time zone of its fields", () => {
  const order = (options, startsAt, endsAt) => jalaliDateRangeField(options).fields[1].validate(endsAt, { ...en, siblingData: { startsAt } });
  const late = messages.en["dateRange.order"];

  assert.equal(order({}, "2025-09-24T23:30", "2025-09-25T01:00"), true);
  assert.equal(order({}, "2025-09-24T23:30", "2025-09-24T01:00"), true);
  assert.equal(order({}, "1404/07/03", "1404/07/02"), late);
  assert.equal(order({}, "1404/07/02", "2025-09-25"), true);
  const withTime = { pickerAppearance: "dayAndTime", timeZone: "America/New_York" };
  assert.equal(order(withTime, "2025-09-24T10:00", "2025-09-24T14:00:00.000Z"), true);
  assert.equal(order(withTime, "2025-09-24T10:00", "2025-09-24T13:59:59.999Z"), late);
});
