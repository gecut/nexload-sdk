import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { importCopy } from "./copies.mjs";

const STATE_KEY = Symbol.for("@nexload-sdk/logger/state");
const require = createRequire(import.meta.url);

function capture() {
  const lines = [];

  return { lines, destination: { write: (line) => lines.push(JSON.parse(line)) } };
}

test("configuration made in one copy is used by every other copy and by require()", async () => {
  delete globalThis[STATE_KEY];
  const first = await importCopy("shared-a");
  const second = await importCopy("shared-b");
  const required = require("../dist/index.js");
  const { lines, destination } = capture();

  first.configureLogger({ service: "shop-web", level: "info", redact: { paths: ["nationalCode"] }, destination });
  assert.equal(new Set([first.logger, second.logger, required.logger]).size, 3, "each copy has its own modules");
  for (const { logger } of [first, second, required]) logger.info({ nationalCode: "0012345678" }, "from a copy");

  assert.equal(lines.length, 3);
  for (const line of lines) {
    assert.equal(line.service, "shop-web");
    assert.equal(line.nationalCode, "[REDACTED]");
  }
  assert.equal(second.getPayloadLoggerConfig().options.base.service, "shop-web");
});

test("state key holds only logger and config", async () => {
  delete globalThis[STATE_KEY];
  const { configureLogger } = await importCopy("shared-c");

  configureLogger({ service: "svc", destination: capture().destination });
  for (const key of Object.keys(globalThis[STATE_KEY])) {
    assert.ok(["configured", "fallbackLogger"].includes(key), `unexpected state key ${key}`);
  }
  assert.ok(globalThis[STATE_KEY].configured.logger);
  assert.ok(globalThis[STATE_KEY].configured.config);
});

test("a second configureLogger call from another copy is ignored without force", async () => {
  delete globalThis[STATE_KEY];
  const first = await importCopy("shared-d");
  const second = await importCopy("shared-e");
  const { lines, destination } = capture();

  first.configureLogger({ service: "one", destination });
  second.configureLogger({ service: "two", destination });
  second.logger.error("after ignored reconfigure");

  assert.equal(lines.at(-1).service, "one");
});
