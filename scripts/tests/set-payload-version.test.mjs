import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { setPayloadVersion } from "../ci/set-payload-version.mjs";

const script = fileURLToPath(new URL("../ci/set-payload-version.mjs", import.meta.url));
const workspace = readFileSync(new URL("../../pnpm-workspace.yaml", import.meta.url), "utf8");
const isPayload = (line) => /^ {2}(?:payload|'@payloadcms\/[^']+'): /u.test(line);

test("the Payload family of the catalog gets the version, and no other line changes", () => {
  const before = workspace.split("\n");
  const after = setPayloadVersion(workspace, "3.95.0").split("\n");

  assert.ok(before.filter(isPayload).length > 5);
  assert.equal(after.length, before.length);

  for (const [index, line] of before.entries()) {
    assert.equal(after[index], isPayload(line) ? `${line.slice(0, line.lastIndexOf(": "))}: 3.95.0` : line);
  }
});

test("only the catalog changes, whatever the quotes, comments and line ends are", () => {
  const source = [
    "packages:",
    "  - 'packages/**'",
    "catalog:",
    "  # payload: 1.0.0",
    "  payload: ^3.97.0 # the platform",
    "  \"@payloadcms/ui\": '3.97.0'",
    "",
    "  payload-other: 1.0.0",
    "  '@payloadcmsx/ui': 1.0.0",
    "overrides:",
    "  payload: 1.0.0",
    "",
  ];

  for (const end of ["\n", "\r\n"]) {
    const expected = source.with(4, "  payload: latest # the platform").with(5, "  \"@payloadcms/ui\": latest").join(end);

    assert.equal(setPayloadVersion(source.join(end), "latest"), expected);
  }
});

test("a version that is not exact is refused", () => {
  for (const version of ["", undefined, "3", "3.95", "^3.95.0", "v3.95.0", "3.95.0 # x", "3.95.0\nzod: 1", "next"]) {
    assert.throws(() => setPayloadVersion(workspace, version), { message: /^Expected an exact version or "latest", got / }, String(version));
  }

  assert.match(setPayloadVersion(workspace, "4.0.0-beta.1"), /^ {2}payload: 4\.0\.0-beta\.1$/mu);
});

test("a workspace without Payload in the catalog is refused", () => {
  assert.throws(() => setPayloadVersion("catalog:\n  zod: 4.6.7\noverrides:\n  payload: 1.0.0\n", "3.95.0"), { message: "pnpm-workspace.yaml has no Payload package in its catalog" });
});

test("the command refuses a wrong version and leaves the file as it is", () => {
  assert.throws(() => execFileSync(process.execPath, [script, "3.x"], { stdio: ["ignore", "ignore", "pipe"] }), ({ status, stderr }) => status === 1 && String(stderr).includes("Expected an exact version"));
  assert.equal(readFileSync(new URL("../../pnpm-workspace.yaml", import.meta.url), "utf8"), workspace);
});
