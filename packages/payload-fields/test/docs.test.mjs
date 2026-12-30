import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import test from "node:test";

import { jalaliDateField, moneyField, parseMoneyToMinorUnits } from "../dist/index.js";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const readme = read("README.md");

const codes = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map(([, code]) => code);
/** The rows of the first table after a heading, without its head. */
function tableAfter(heading) {
  const [, section] = readme.split(`\n### ${heading}\n`);
  assert.ok(section, heading);
  const lines = section.split("\n").slice(section.split("\n").findIndex((line) => line.startsWith("|")));
  const rows = lines.slice(2, lines.findIndex((line) => !line.startsWith("|")));

  return rows.map((row) => row.split("|").slice(1, -1));
}
/** Runs the last `beforeValidate` hook of a field, as Payload does. */
const store = async (field, value) => {
  const req = { i18n: { language: "en" }, t: (key) => key };

  return field.hooks.beforeValidate.at(-1)({ field, path: [field.name], req, siblingFields: [field], value }).catch((error) => {
    if (error.name !== "ValidationError") throw error;

    return "refused";
  });
};

test("the README names every entry of the package", () => {
  const entries = Object.keys(JSON.parse(read("package.json")).exports).map((entry) => `@nexload-sdk/payload-fields${entry.slice(1)}`);
  const documented = codes(readme.slice(readme.indexOf("\n## API\n"), readme.indexOf("\n## Configuration\n"))).filter((code) => code.startsWith("@nexload-sdk/payload-fields"));

  assert.deepEqual(documented.sort(), entries.sort());
});

test("the README names the classes of the Admin components, and no other ones", () => {
  const className = /(?<![\w-])(?:money-field|jalali-date-field|jalali-date-filter|money-filter|slug-field-component)(?:__\w+)?(?![\w-])/g;
  const built = globSync("dist/{admin,internal}/**/*.js", { cwd: new URL("../", import.meta.url) })
    // The name of an entry looks like a class.
    .map((file) => read(file).replace(/admin\/[\w-]+/g, "")).join("\n");
  const classes = (text) => [...new Set(text.match(className))].sort();

  assert.deepEqual(classes(tableAfter("Admin CSS").flat().join(" ")), classes(built));
});

test("the README tells the truth about the text of an amount", async () => {
  const rows = tableAfter("Text of an amount");
  assert.ok(rows.length > 5);
  for (const [texts, stored] of rows) {
    const [expected] = codes(stored);
    for (const text of codes(texts).map((code) => JSON.parse(code))) {
      const amount = await store(moneyField({ name: "price", currency: "IRT", allowNegative: true }), text);
      assert.equal(String(amount), expected ?? "refused", text);
      if (!expected) assert.throws(() => parseMoneyToMinorUnits(text, "IRT"), TypeError, text);
    }
  }
});

test("the README tells the truth about the text of a date", async () => {
  const rows = tableAfter("Text of a date");
  assert.ok(rows.length > 8);
  for (const [appearances, texts, stored] of rows) {
    const [expected] = codes(stored);
    for (const pickerAppearance of codes(appearances)) {
      for (const text of codes(texts).map((code) => JSON.parse(code))) {
        assert.equal(await store(jalaliDateField({ name: "day", pickerAppearance }), text), expected === "null" ? null : expected ?? "refused", `${pickerAppearance} ${text}`);
      }
    }
  }
});
