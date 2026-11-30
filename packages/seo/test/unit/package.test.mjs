import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("ships three ESM entries without cross-framework imports", async () => {
  const manifest = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.type, "module");
  assert.equal(manifest.exports["."].import, "./dist/index.js");
  assert.equal(manifest.exports["./next"].import, "./dist/next/index.js");
  assert.equal(manifest.exports["./payload"].import, "./dist/payload/index.js");
  for (const peer of ["next", "payload", "@payloadcms/plugin-seo"]) {
    assert.equal(manifest.peerDependenciesMeta[peer].optional, true);
  }
  const root = await readFile(new URL("../../dist/index.js", import.meta.url), "utf8");
  const next = await readFile(new URL("../../dist/next/index.js", import.meta.url), "utf8");
  const payload = await readFile(new URL("../../dist/payload/index.js", import.meta.url), "utf8");
  for (const forbidden of [/from\s+["']payload/, /from\s+["']@payloadcms\//, /from\s+["']next/]) {
    assert.doesNotMatch(root, forbidden);
  }
  for (const forbidden of [/from\s+["']payload/, /from\s+["']@payloadcms\//]) {
    assert.doesNotMatch(next, forbidden);
  }
  assert.doesNotMatch(payload, /from\s+["']next/);
  assert.ok(existsSync(new URL("../../dist/payload/admin.css", import.meta.url)));
  assert.equal(
    readdirSync(new URL("../../dist/", import.meta.url), { recursive: true }).some((f) =>
      String(f).endsWith(".cjs"),
    ),
    false,
  );
});
