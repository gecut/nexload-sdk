import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

import { readClosure } from "./closure.mjs";

test("every subpath loads with import and with require()", async () => {
  const require = createRequire(import.meta.url);

  for (const m of [
    "digits",
    "text",
    "mobile",
    "identity",
    "bank",
    "money",
    "date",
    "relative",
    "geo",
    "zod",
  ]) {
    const specifier = `@nexload-sdk/persian/${m}`;
    const names = Object.keys(await import(specifier));
    assert.ok(names.length > 0, m);
    assert.deepEqual(Object.keys(require(specifier)), names, m);
  }
});
test("the entries share one copy of the digits module", () => {
  const dist = new URL("../dist/", import.meta.url);
  const holding = readdirSync(dist, { recursive: true }).filter(
    (file) =>
      file.endsWith(".js") &&
      readFileSync(new URL(file, dist), "utf8").includes("function toEnglishDigits("),
  );
  assert.equal(holding.length, 1, String(holding));
});
test("root does not load zod", async () => {
  const root = await import("../dist/index.js");
  assert.equal(typeof root.normalizeIranMobile, "function");
  assert.equal("iranMobileSchema" in root, false);
  assert.doesNotMatch(
    readClosure(new URL("../dist/index.js", import.meta.url)),
    /from ["']zod["']/,
  );
});
test("no runtime dependencies", () => {
  const pkg = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.peerDependenciesMeta.zod.optional, true);
});
