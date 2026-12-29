import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { readClosure } from "../closure.mjs";

function specifiers(code) {
  const found = [];
  const patterns = [
    /\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']/g,
  ];
  for (const re of patterns) {
    for (const match of code.matchAll(re)) {
      found.push(match[1]);
    }
  }
  return found;
}

function hasForbiddenSpecifier(code, prefixes) {
  return specifiers(code).some((spec) =>
    prefixes.some((prefix) =>
      prefix.endsWith("/")
        ? spec.startsWith(prefix)
        : spec === prefix || spec.startsWith(`${prefix}/`),
    ),
  );
}

test("ships three ESM entries without cross-framework imports", async () => {
  const manifest = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.type, "module");
  assert.equal(manifest.exports["."].import, "./dist/index.js");
  assert.equal(manifest.exports["./next"].import, "./dist/next/index.js");
  assert.equal(manifest.exports["./payload"].import, "./dist/payload/index.js");
  for (const peer of ["next", "payload", "@payloadcms/plugin-seo"]) {
    assert.equal(manifest.peerDependenciesMeta[peer].optional, true);
  }
  const root = readClosure(new URL("../../dist/index.js", import.meta.url));
  const next = readClosure(new URL("../../dist/next/index.js", import.meta.url));
  const payload = readClosure(new URL("../../dist/payload/index.js", import.meta.url));
  assert.equal(hasForbiddenSpecifier(root, ["next", "payload", "@payloadcms/"]), false);
  assert.equal(hasForbiddenSpecifier(next, ["payload", "@payloadcms/"]), false);
  assert.equal(hasForbiddenSpecifier(payload, ["next"]), false);
  assert.ok(existsSync(new URL("../../dist/payload/admin.css", import.meta.url)));
  assert.equal(
    readdirSync(new URL("../../dist/", import.meta.url), { recursive: true }).some((f) =>
      String(f).endsWith(".cjs"),
    ),
    false,
  );
});
