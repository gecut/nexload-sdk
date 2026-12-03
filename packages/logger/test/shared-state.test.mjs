import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const STATE_KEY = Symbol.for("@nexload-sdk/logger/state");
const require = createRequire(import.meta.url);

function capture() {
  const lines = [];

  return { lines, destination: { write: (line) => lines.push(JSON.parse(line)) } };
}

test("configuration made in one module instance is used by every other instance", async () => {
  delete globalThis[STATE_KEY];
  const first = await import("../dist/index.mjs?shared-a");
  const second = await import("../dist/index.mjs?shared-b");
  const cjs = require("../dist/index.cjs");
  const { lines, destination } = capture();

  first.configureLogger({ service: "shop-web", level: "info", redact: { paths: ["nationalCode"] }, destination });
  second.logger.info({ nationalCode: "0012345678" }, "from second esm instance");
  cjs.logger.info({ nationalCode: "0012345678" }, "from cjs instance");

  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.equal(line.service, "shop-web");
    assert.equal(line.nationalCode, "[REDACTED]");
  }
  assert.equal(second.getPayloadLoggerConfig().options.base.service, "shop-web");
});

test("state key holds only logger and config", async () => {
  delete globalThis[STATE_KEY];
  const { configureLogger } = await import("../dist/index.mjs?shared-c");

  configureLogger({ service: "svc", destination: capture().destination });
  for (const key of Object.keys(globalThis[STATE_KEY])) {
    assert.ok(["configured", "fallbackLogger"].includes(key), `unexpected state key ${key}`);
  }
  assert.ok(globalThis[STATE_KEY].configured.logger);
  assert.ok(globalThis[STATE_KEY].configured.config);
});

test("a second configureLogger call from another instance is ignored without force", async () => {
  delete globalThis[STATE_KEY];
  const first = await import("../dist/index.mjs?shared-d");
  const second = await import("../dist/index.mjs?shared-e");
  const { lines, destination } = capture();

  first.configureLogger({ service: "one", destination });
  second.configureLogger({ service: "two", destination });
  second.logger.error("after ignored reconfigure");

  assert.equal(lines.at(-1).service, "one");
});
