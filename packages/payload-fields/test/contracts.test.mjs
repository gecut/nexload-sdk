import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

import { IRT, formatJalaliDate, formatMoney, formatSlug, moneyField, parseMoneyToMinorUnits, payloadFieldsPlugin, slugField, withJalaliDates, withJalaliTimestamps } from "../dist/index.js";
import { readClosure } from "./closure.mjs";

test("builds every documented server subpath", async () => {
  const [slug, date, money] = await Promise.all([
    import("../dist/slug/index.js"),
    import("../dist/date/index.js"),
    import("../dist/money/index.js"),
  ]);

  assert.equal(typeof slug.slugField, "function");
  assert.equal(typeof date.jalaliDateField, "function");
  assert.equal(typeof money.moneyField, "function");
});

test("every admin entry starts with \"use client\" and reaches no payload import", () => {
  const dist = new URL("../dist/", import.meta.url);
  const admin = globSync("admin/*.js", { cwd: dist });
  assert.equal(admin.length, 9);
  for (const file of admin) {
    assert.match(readFileSync(new URL(file, dist), "utf8"), /^\/\/ .+\n"use client";\n/, file);
    assert.doesNotMatch(readClosure(new URL(file, dist)), /["']payload(?:\/[^"']*)?["']/, file);
  }
});

test("the calendar style lies in the layer of Payload, so a style of the host wins", () => {
  const dist = new URL("../dist/", import.meta.url);
  const css = readFileSync(new URL("admin/jalali-calendar.css", dist), "utf8");
  assert.ok(css.startsWith("@layer payload-default {"));
  assert.ok(css.includes(".rdp-root"));
  assert.equal(css.split("{").length, css.split("}").length);

  const imports = globSync("**/*.js", { cwd: dist }).flatMap((file) =>
    [...readFileSync(new URL(file, dist), "utf8").matchAll(/\bimport\s*\(?"([^"]+\.css)"/g)].map(([, specifier]) => [file, specifier]));
  assert.deepEqual(imports.sort(), [
    ["admin/jalali-date-field.js", "./jalali-calendar.css"],
    ["admin/jalali-date-filter.js", "./jalali-calendar.css"],
  ]);
  // A bundler drops a file without side effects, and with it the style.
  assert.deepEqual(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).sideEffects, ["*.css"]);
});

test("every component that a field names in the import map is an export of the package", async () => {
  const { exports } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const [field] = withJalaliDates([{ name: "startsAt", type: "date" }]);
  for (const component of [field, moneyField({ name: "price", currency: "IRT" })].flatMap(({ admin }) => Object.values(admin.components))) {
    const [specifier, name] = component.path.split("#");
    const file = exports[specifier.replace("@nexload-sdk/payload-fields", ".")].import;
    assert.match(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), new RegExp(`export \\{[^}]*\\b${name}\\b`), component.path);
  }
});

test("the message table is built once", () => {
  const dist = new URL("../dist/", import.meta.url);
  const holders = globSync("**/*.js", { cwd: dist }).filter((file) => readFileSync(new URL(file, dist), "utf8").includes('"date.invalid": "Invalid date."'));
  assert.equal(holders.length, 1, String(holders));
});

test("payload itself stays out of the browser", async () => {
  // Shared code imports the factories into browser bundles. Only the `browser` entry of package.json keeps payload out.
  const { build } = createRequire(import.meta.resolve("@nexload-sdk/bundler"))("esbuild");
  const { outputFiles: [bundle] } = await build({
    bundle: true, entryPoints: [new URL("../dist/index.js", import.meta.url).pathname], format: "esm", logLevel: "silent", platform: "browser", write: false,
  });
  const { jalaliDateField, moneyField } = await import(`data:text/javascript,${encodeURIComponent(bundle.text)}`);
  const args = { req: { i18n: { language: "en" } } };
  assert.equal(jalaliDateField({ name: "day" }).validate("1404/07", args), "Invalid date.");
  assert.equal(moneyField({ name: "price", currency: "IRT" }).validate(1.5, args), "Amount must be an integer.");
});

test("the server entries load payload only on demand", () => {
  for (const file of ["index.js", "date/index.js", "money/index.js", "schema/index.js"]) {
    assert.doesNotMatch(readClosure(new URL(`../dist/${file}`, import.meta.url)), /from ["']payload["']/, file);
  }
});

test("normalizes Unicode slugs", () => {
  assert.equal(formatSlug("  كِتاب_جدید 😀 ۱۲ "), "کتاب-جدید-12");
});

test("parses exact Persian money", () => {
  assert.equal(parseMoneyToMinorUnits("۱۲۳٬۴۵۶", IRT), 123456);
  assert.equal(formatMoney(123456, IRT), "۱۲۳٬۴۵۶ تومان");
});

test("keeps money server contract integer-only", () => {
  const field = moneyField({ name: "price", currency: "IRT" });
  assert.equal(field.validate?.(12.5, { required: false, req: { i18n: { language: "fa" } } }), "مبلغ باید یک عدد صحیح معتبر باشد.");
});

test("enforces money bounds and negative policy", () => {
  const field = moneyField({
    name: "price",
    currency: "IRT",
    minMinorUnits: 100,
    maxMinorUnits: 1_000,
  });

  assert.equal(field.validate?.(-1, { required: false, req: { i18n: { language: "fa" } } }), "مبلغ منفی مجاز نیست.");
  assert.equal(field.validate?.(99, { required: false, req: { i18n: { language: "fa" } } }), "مبلغ کمتر از حد مجاز است.");
  assert.equal(field.validate?.(1_001, { required: false, req: { i18n: { language: "fa" } } }), "مبلغ بیشتر از حد مجاز است.");
  assert.equal(field.validate?.(100, { required: false, req: { i18n: { language: "fa" } } }), true);
  assert.throws(() => moneyField({ name: "price", currency: "IRT", minMinorUnits: 2, maxMinorUnits: 1 }));
});

test("builds localized lock and collision-safe timestamps", () => {
  const [, lock] = slugField({ overrides: { slug: { localized: true } } });
  assert.equal(lock.localized, true);
  assert.throws(() => withJalaliTimestamps([{ name: "createdAtJalali", type: "text" }]));
});

test("formats invalid Jalali date as null", () => {
  assert.equal(formatJalaliDate("invalid"), null);
});

test("regenerates locked slugs when the source changes", async () => {
  const [field] = slugField();
  const hook = field.hooks?.beforeValidate?.at(-1);

  assert.equal(await hook?.({
    data: { title: "عنوان جدید", slugLock: true },
    operation: "update",
    originalDoc: { title: "عنوان قبلی", slug: "عنوان-قبلی" },
    previousSiblingDoc: { slug: "عنوان-قبلی" },
    siblingData: { slugLock: true },
    value: "عنوان-قبلی",
  }), "عنوان-جدید");

  assert.equal(await hook?.({
    data: { title: "", slugLock: true },
    operation: "update",
    originalDoc: { title: "عنوان قبلی", slug: "عنوان-قبلی" },
    previousSiblingDoc: { slug: "عنوان-قبلی" },
    siblingData: { slugLock: true },
    value: "عنوان-قبلی",
  }), "عنوان-قبلی");

  assert.equal(await hook?.({
    data: { title: null, slugLock: true },
    operation: "update",
    originalDoc: { title: "عنوان قبلی", slug: "اسلاگ-سفارشی" },
    previousSiblingDoc: { slug: "اسلاگ-سفارشی" },
    siblingData: { slugLock: true },
    value: "اسلاگ-سفارشی",
  }), "اسلاگ-سفارشی");
});

test("protects slug generation with auth and access checks", async () => {
  const plugin = payloadFieldsPlugin({
    generateSlugAccess: ({ req }) => req.user?.role === "editor",
    slugGenerators: {
      ai: async ({ sourceValue }) => `${sourceValue} ویژه`,
    },
  });
  const endpoint = plugin({}).endpoints?.at(-1);

  const unauthenticated = await endpoint.handler({ user: null });
  assert.equal(unauthenticated.status, 401);

  const forbidden = await endpoint.handler({
    user: { role: "viewer" },
    json: async () => ({ generator: "ai", sourceValue: "محصول" }),
  });
  assert.equal(forbidden.status, 403);

  const allowed = await endpoint.handler({
    user: { role: "editor" },
    json: async () => ({ generator: "ai", sourceValue: "محصول" }),
  });
  assert.equal(allowed.status, 200);
  assert.deepEqual(await allowed.json(), { slug: "محصول-ویژه" });
});

test("rejects invalid and inherited slug generator input", async () => {
  const plugin = payloadFieldsPlugin({ slugGenerators: {} });
  const endpoint = plugin({}).endpoints?.at(-1);

  const nullBody = await endpoint.handler({
    user: { role: "editor" },
    json: async () => null,
  });
  assert.equal(nullBody.status, 400);

  const inherited = await endpoint.handler({
    user: { role: "editor" },
    json: async () => ({ generator: "toString", sourceValue: "محصول" }),
  });
  assert.equal(inherited.status, 404);
});

test("logs a failed slug generator once and responds 500", async () => {
  const entries = [];
  const plugin = payloadFieldsPlugin({
    slugGenerators: {
      broken: async () => {
        throw new Error("provider down");
      },
    },
  });
  const endpoint = plugin({}).endpoints?.at(-1);

  const response = await endpoint.handler({
    user: { role: "editor" },
    json: async () => ({ generator: "broken", sourceValue: "محصول" }),
    payload: { logger: { error: (entry, message) => entries.push({ entry, message }) } },
  });

  assert.equal(response.status, 500);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].message, "Slug generation failed");
  assert.equal(entries[0].entry.event, "payload_fields.slug.generation_failed");
  assert.equal(entries[0].entry.generator, "broken");
  assert.equal(entries[0].entry.outcome, "failure");
  assert.equal(entries[0].entry.err.message, "provider down");
  assert.equal("sourceValue" in entries[0].entry, false);
});

test("a generator that gives no slug fails like one that throws", async () => {
  for (const generated of ["", "  ", "---", "!!!", undefined, null]) {
    const entries = [];
    const endpoint = payloadFieldsPlugin({ slugGenerators: { ai: async () => generated } })({}).endpoints.at(-1);
    const response = await endpoint.handler({
      user: { role: "editor" },
      i18n: { language: "en" },
      json: async () => ({ generator: "ai", sourceValue: "محصول" }),
      payload: { logger: { error: (entry) => entries.push(entry) } },
    });

    assert.equal(response.status, 500, String(generated));
    assert.deepEqual(await response.json(), { error: { code: "PAYLOAD_FIELDS_GENERATION_FAILED", message: "Slug generation failed." } });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].event, "payload_fields.slug.generation_failed");
    assert.equal(entries[0].generator, "ai");
    assert.match(entries[0].err.message, /letter or digit/);
  }
});
