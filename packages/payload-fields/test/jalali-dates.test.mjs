import assert from "node:assert/strict";
import test from "node:test";

import { buildConfig, ValidationError } from "payload";

import { jalaliDateField, jalaliDateRangeField, payloadFieldsPlugin, withJalaliDates } from "../dist/index.js";
import { withJalaliDates as fromDate } from "../dist/date/index.js";

const PACKAGE = "@nexload-sdk/payload-fields/admin";
const PATHS = {
  Field: `${PACKAGE}/jalali-date-field#JalaliDateFieldComponent`,
  Cell: `${PACKAGE}/jalali-date-cell#JalaliDateCell`,
  Filter: `${PACKAGE}/jalali-date-filter#JalaliDateFilter`,
};
const paths = (field) => Object.fromEntries(Object.entries(field.admin?.components ?? {}).map(([slot, component]) => [slot, component?.path ?? component]));
const props = (field, slot = "Filter") => field.admin.components[slot].clientProps;
const date = (name, more = {}) => ({ name, type: "date", ...more });

test("a date field gets the Jalali components, and the config stays as it was", () => {
  assert.equal(fromDate, withJalaliDates);
  const fields = [{ name: "title", type: "text" }, date("startsAt", { required: true, admin: { position: "sidebar" } })];
  const before = structuredClone(fields);
  const [title, field] = withJalaliDates(fields);

  assert.deepEqual(fields, before);
  assert.equal(title, fields[0]);
  assert.deepEqual(paths(field), PATHS);
  assert.equal(field.required, true);
  assert.equal(field.admin.position, "sidebar");
  assert.deepEqual(props(field), {
    name: "startsAt",
    appearance: "dayOnly",
    timeZone: "Asia/Tehran",
    display: { digits: "persian", dateStyle: "medium", timeZone: "Asia/Tehran" },
    calendarYearsAhead: 10,
  });
  assert.equal(field.validate, undefined, "Payload adds its own");
});

test("a component of the host stays", () => {
  const [field] = withJalaliDates([date("startsAt", { admin: { components: { Cell: "@/cell#Cell", Filter: false } } })]);
  assert.deepEqual(paths(field), { ...PATHS, Cell: "@/cell#Cell", Filter: false });
});

test("dates are found at every depth", () => {
  const day = () => date("day");
  const input = [
    { name: "group", type: "group", fields: [day()] },
    { type: "row", fields: [day()] },
    { type: "collapsible", label: "x", fields: [day()] },
    { type: "tabs", tabs: [{ label: "x", fields: [day()] }, { name: "tab", fields: [{ name: "rows", type: "array", fields: [day()] }] }] },
    { name: "layout", type: "blocks", blocks: [{ slug: "a", fields: [day()] }], blockReferences: ["shared", { slug: "b", fields: [day()] }] },
  ];
  const before = structuredClone(input);
  const [group, row, collapsible, tabs, layout] = withJalaliDates(input);

  for (const [field] of [
    group.fields, row.fields, collapsible.fields, tabs.tabs[0].fields, tabs.tabs[1].fields[0].fields, layout.blocks[0].fields, layout.blockReferences[1].fields,
  ]) assert.deepEqual(paths(field), PATHS);
  assert.equal(layout.blockReferences[0], "shared");
  assert.deepEqual(input, before);

  const plain = [{ name: "group", type: "group", fields: [{ name: "title", type: "text" }] }];
  assert.equal(withJalaliDates(plain), plain, "nothing to change");
});

test("a block stays one object, also when it holds itself", () => {
  const block = { slug: "section", fields: [date("day")] };
  block.fields.push({ name: "inner", type: "blocks", blocks: [block] });
  const [first, second] = withJalaliDates(["first", "second"].map((name) => ({ name, type: "blocks", blocks: [block] })));

  assert.equal(first.blocks[0], second.blocks[0]);
  assert.deepEqual(paths(first.blocks[0].fields[0]), PATHS);
  assert.equal(first.blocks[0].fields[1].blocks[0], first.blocks[0]);
  assert.equal(block.fields[0].admin, undefined);
});

test("some dates are left alone", () => {
  const own = jalaliDateField({ name: "own", display: { digits: "latin" } });
  const zoned = date("zoned", { timezone: true });
  const input = [own, zoned, date("skipped"), date("day")];
  const seen = [];
  const output = withJalaliDates(input, { field: (field) => { seen.push(field.name); return field.name === "skipped" ? false : undefined; } });

  assert.deepEqual(output.slice(0, 3).map((field, index) => field === input[index]), [true, true, true]);
  assert.deepEqual(paths(output[3]), PATHS);
  assert.deepEqual(seen, ["skipped", "day"]);
  // A second pass finds nothing new.
  assert.equal(withJalaliDates(output, { field: (field) => (field.name === "skipped" ? false : undefined) }), output);
});

test("appearance, display and bounds come from the field and the options", () => {
  const appearances = ["dayOnly", "monthOnly", "timeOnly", "dayAndTime", "default", undefined];
  const fields = withJalaliDates(appearances.map((pickerAppearance, index) => date(`d${index}`, { admin: { date: { pickerAppearance } } })), {
    timeZone: "Asia/Kabul",
    display: { digits: "latin" },
  });
  assert.deepEqual(fields.map((field) => props(field, "Field").appearance), ["dayOnly", "monthOnly", "timeOnly", "dayAndTime", "dayOnly", "dayOnly"]);
  // Payload's calendar cannot filter by a time either.
  assert.deepEqual(fields.map((field) => "Filter" in field.admin.components), [true, true, false, true, true, true]);
  assert.deepEqual(props(fields[3], "Cell").display, { digits: "latin", dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kabul" });

  const [chosen, bounded] = withJalaliDates([
    date("chosen"),
    date("bounded", { admin: { date: { minDate: new Date(0), maxDate: new Date(Number.NaN) } } }),
  ], { display: { digits: "latin" }, field: ({ name }) => (name === "chosen" ? { pickerAppearance: "dayAndTime", display: { dateStyle: "short" } } : undefined) });
  assert.equal(props(chosen).appearance, "dayAndTime");
  assert.deepEqual(props(chosen).display, { digits: "latin", dateStyle: "short", timeStyle: "short", timeZone: "Asia/Tehran" });
  assert.equal(props(bounded, "Field").min, "1970-01-01T00:00:00.000Z");
  assert.equal("max" in props(bounded, "Field"), false);
  // Payload compares a day only where the config of the field says that it is one.
  assert.equal(chosen.admin.date.pickerAppearance, "dayAndTime");
  assert.equal("pickerAppearance" in bounded.admin.date, false);
});

test("text from a client is stored in the time zone of the field or refused, after the hooks of the host", async () => {
  const calls = [];
  const [field] = withJalaliDates([date("day", { hooks: { beforeValidate: [({ value }) => { calls.push(value); return value; }], afterRead: [() => 1] } })]);
  const run = async (value) => {
    let current = value;
    for (const hook of field.hooks.beforeValidate) {
      current = await hook({ value: current, field, path: ["day"], schemaPath: ["day"], data: {}, siblingData: {}, req: { i18n: { language: "en" }, t: (key) => key } });
    }

    return current;
  };
  assert.equal(field.hooks.afterRead.length, 1);
  assert.equal(await run("1404/07/02"), "2025-09-24T08:30:00.000Z");
  assert.equal(await run("2025-09-24T10:15:00.000Z"), "2025-09-24T10:15:00.000Z");
  assert.equal(await run(undefined), undefined);
  assert.equal(await run(""), null);
  await assert.rejects(run("garbage"), (err) => err instanceof ValidationError && err.data.errors[0].message === "Invalid date." && err.data.errors[0].path === "day");
  assert.equal(calls.length, 5);
});

test("the factory gives a list filter, except for a time", () => {
  const field = jalaliDateField({ name: "day", calendarYearsAhead: 2, timeZone: "Asia/Kabul" });
  assert.deepEqual(paths(field), PATHS);
  assert.deepEqual(props(field), { name: "day", appearance: "dayOnly", timeZone: "Asia/Kabul", display: props(field, "Cell").display, calendarYearsAhead: 2 });
  assert.equal(paths(jalaliDateField({ name: "at", pickerAppearance: "timeOnly" })).Filter, undefined);
  assert.equal(paths(jalaliDateField({ name: "day", overrides: { admin: { components: { Filter: "@/own#Filter" } } } })).Filter, "@/own#Filter");
  assert.deepEqual(jalaliDateRangeField().fields.map((inner) => props(inner).name), ["startsAt", "endsAt"]);
});

const TIMESTAMPS = ["updatedAt", "createdAt", "deletedAt"];
const text = { name: "title", type: "text" };
const own = { name: "createdAt", type: "date", label: "Made" };
const collections = () => [
  { slug: "plain", fields: [text, date("day")] },
  { slug: "trashed", trash: true, versions: { drafts: true }, fields: [text] },
  { slug: "bare", timestamps: false, fields: [text] },
  { slug: "partly", fields: [{ ...own }, text] },
  { slug: "nested", fields: [{ type: "row", fields: [{ ...own }] }, text] },
  { slug: "members", auth: true, fields: [] },
  { slug: "files", upload: true, fields: [] },
  { slug: "ordered", orderable: true, fields: [text] },
];
const build = (options, more = {}) => buildConfig({
  collections: collections(),
  globals: [{ slug: "season", fields: [text, date("day")] }],
  blocks: [{ slug: "shared", fields: [date("day")] }],
  db: { defaultIDType: "text", init: () => ({}) },
  plugins: [payloadFieldsPlugin(options)],
  secret: "test-secret-must-be-at-least-32-chars-long!",
  typescript: { autoGenerate: false },
  ...more,
});
const outline = (fields) => fields.map((field) => ({
  name: field.name, type: field.type, index: field.index, unique: field.unique, required: field.required, hidden: field.hidden,
  label: typeof field.label === "function" ? field.label({ t: (key) => key }) : field.label,
  admin: Object.fromEntries(Object.entries(field.admin ?? {}).filter(([key]) => key !== "components")),
  fields: field.fields && outline(field.fields),
}));

test("the plugin changes only the components of the dates: no field, order, index or flag, so no migration", async () => {
  const [without, withDates] = [await build({}), await build({ jalaliDates: true })];

  for (const kind of ["collections", "globals", "blocks"]) {
    assert.deepEqual(
      withDates[kind].map(({ slug, fields }) => [slug, outline(fields)]),
      without[kind].map(({ slug, fields }) => [slug, outline(fields)]),
    );
  }
  assert.ok(without.collections.every(({ fields }) => fields.every((field) => !field.admin?.components?.Filter)));
});

test("the plugin finds the timestamps, the globals, the shared blocks and the dates of other plugins", async () => {
  const other = (config) => ({ ...config, collections: [...config.collections, { slug: "late", fields: [date("paidAt")] }] });
  const config = await build({ jalaliDates: { display: { digits: "latin" } } }, { plugins: [payloadFieldsPlugin({ jalaliDates: { display: { digits: "latin" } } }), other] });
  const find = (slug, name) => config.collections.find((collection) => collection.slug === slug).fields.find((field) => field.name === name);

  for (const [slug, names] of [["plain", TIMESTAMPS.slice(0, 2)], ["trashed", TIMESTAMPS], ["partly", ["updatedAt", "createdAt"]], ["members", ["updatedAt"]]]) {
    for (const name of names) {
      const field = find(slug, name);
      assert.deepEqual(paths(field), PATHS, `${slug}.${name}`);
      assert.equal(props(field).appearance, "dayAndTime", `${slug}.${name}`);
      assert.equal(props(field, "Cell").display.timeStyle, "short");
      assert.equal(props(field, "Cell").display.digits, "latin");
    }
  }
  assert.equal(find("bare", "createdAt"), undefined);
  assert.equal(find("plain", "deletedAt"), undefined);
  assert.equal(props(find("plain", "day")).appearance, "dayOnly");
  assert.deepEqual(paths(find("late", "paidAt")), PATHS);
  assert.deepEqual(paths(config.globals.find(({ slug }) => slug === "season").fields[1]), PATHS);
  assert.deepEqual(paths(config.blocks[0].fields[0]), PATHS);
});

test("a timestamp for which `field` returns false stays Payload's own", async () => {
  const config = await build({ jalaliDates: { field: ({ name }) => (name === "updatedAt" ? false : undefined) } });
  const { fields } = config.collections[0];
  assert.deepEqual(fields.map((field) => field.name), ["title", "day", "updatedAt", "createdAt"]);
  assert.equal(fields[2].admin.components, undefined);
  assert.deepEqual(paths(fields[3]), PATHS);
});
