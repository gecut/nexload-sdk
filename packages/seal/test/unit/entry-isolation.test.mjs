import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../../dist/${path}`, import.meta.url), "utf8");

const OPEN_PATH = /compactDecrypt|importPKCS8|@nexload-sdk\/seal\/open|open\/opener/;

test("sealer and payload entries do not contain the open path", async () => {
  for (const entry of ["index.js", "payload/index.js", "payload/client/index.js", "payload/client/helpers.js"]) {
    assert.doesNotMatch(await read(entry), OPEN_PATH, entry);
  }
});

test("the open entry does contain it (sanity check of the probe)", async () => {
  assert.match(await read("open/index.js"), /compactDecrypt/);
});

test("root and open entries import no framework", async () => {
  for (const entry of ["index.js", "open/index.js"]) {
    const code = await read(entry);
    assert.doesNotMatch(code, /from "(?:payload|zod|react|@payloadcms\/ui)"/, entry);
  }
});

test("the client entry keeps its use client directive", async () => {
  const head = (await read("payload/client/index.js")).split("\n").slice(0, 3).join("\n");
  assert.match(head, /["']use client["']/);
});

test("the payload entry never imports the client component at runtime", async () => {
  assert.doesNotMatch(await read("payload/index.js"), /@payloadcms\/ui|from "react"/);
});
