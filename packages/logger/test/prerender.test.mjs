import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { installCopy } from "./copies.mjs";

const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

const entries = await Promise.all(["prerender", "prerender-late"].map(async (name) => fileURLToPath(await installCopy(name))));
const output = execFileSync(process.execPath, [fileURLToPath(new URL("fixtures/prerender.cjs", import.meta.url)), ...entries], {
  encoding: "utf8",
  env: { ...process.env, NODE_ENV: "production", NEXT_RUNTIME: "nodejs", __NEXT_CACHE_COMPONENTS: "true", LOG_LEVEL: "" },
});
const [fallbackLine, result] = output.trim().split("\n").map((line) => JSON.parse(line));
const {
  "control: Date.now()": clock, "control: randomUUID()": random, "control: Date.now(), client component": clientClock, ...aborted
} = result.aborted;

function assertTime({ time }) {
  assert.equal(new Date(time).toISOString(), time);
  assert.ok(Math.abs(Date.now() - Date.parse(time)) < 60_000, time);
}

test("the fixture ends a prerender that reads the clock or a random id", () => {
  assert.equal(clock, true);
  assert.equal(random, true);
  assert.equal(clientClock, true);
});

for (const [name, isAborted] of Object.entries(aborted)) {
  test(`does not end a prerender: ${name}`, () => {
    assert.equal(isAborted, false);
  });
}

test("each line of a prerender is written with the current time", () => {
  assert.equal(fallbackLine.msg, "not configured");
  assert.equal(result.lines.length, 8);
  for (const line of [fallbackLine, ...result.lines]) assertTime(line);
});

test("a line of a prerender keeps the request context", () => {
  const line = result.lines.find(({ msg }) => msg === "context");

  assert.equal(line.traceId, "trace-1234");
  assert.equal(line.module, "page");
});

test("trace ids of a prerender are different UUIDs", () => {
  assert.equal(new Set(result.ids).size, 4);
  for (const id of result.ids) assert.match(id, UUID);
});
