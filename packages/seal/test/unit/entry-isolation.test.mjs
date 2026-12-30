import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { readClosure } from "../closure.mjs";

const entryUrl = (path) => new URL(`../../dist/${path}`, import.meta.url);
const read = (path) => readClosure(entryUrl(path));

const OPEN_PATH = /compactDecrypt|importPKCS8|@nexload-sdk\/seal\/open|open\/opener/;

test("sealer and payload entries do not contain the open path", () => {
  for (const entry of ["index.js", "payload/index.js", "payload/client/index.js", "payload/client/helpers.js"]) {
    assert.doesNotMatch(read(entry), OPEN_PATH, entry);
  }
});

test("the open entry does contain it (sanity check of the probe)", () => {
  assert.match(read("open/index.js"), /compactDecrypt/);
});

test("root and open entries import no framework", () => {
  for (const entry of ["index.js", "open/index.js"]) {
    const code = read(entry);
    assert.doesNotMatch(code, /from "(?:payload|zod|react|@payloadcms\/ui)"/, entry);
  }
});

test("the client entry keeps its use client directive", async () => {
  const head = (await readFile(entryUrl("payload/client/index.js"), "utf8")).split("\n").slice(0, 3).join("\n");
  assert.match(head, /["']use client["']/);
});

test("the payload entry never imports the client component at runtime", () => {
  assert.doesNotMatch(read("payload/index.js"), /@payloadcms\/ui|from "react"/);
});

test("the admin entry leaves out the parts of Zod that nobody uses", async () => {
  // The bundler package owns esbuild; taking it from there adds no dependency.
  const { build } = createRequire(new URL("../../../../tools/bundler/package.json", import.meta.url))("esbuild");
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(entryUrl("payload/client/index.js"))],
    bundle: true,
    external: ["react", "react/*", "@payloadcms/ui"],
    format: "esm",
    logLevel: "silent",
    minify: true,
    platform: "browser",
    write: false,
  });
  const size = gzipSync(outputFiles[0].contents).length;
  assert.ok(size <= 60_000, `${size} bytes gzip`);
});
