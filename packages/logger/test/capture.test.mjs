import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import * as browser from "../dist/index.browser.js";
import { configureLogger, getLoggerService, logger } from "../dist/index.js";
import { captureLogs } from "../dist/testing.js";
import { importCopy } from "./copies.mjs";

const STATE_KEY = Symbol.for("@nexload-sdk/logger/state");
const second = await importCopy("capture");

function memory() {
  const lines = [];

  return { lines, destination: { write: (line) => lines.push(JSON.parse(line)) } };
}

const messages = (entries) => entries.map(({ msg }) => msg);

beforeEach(() => {
  delete globalThis[STATE_KEY];
  delete process.env.SERVICE_NAME;
});

for (const [name, entry] of [["Node", { configureLogger, getLoggerService }], ["browser", browser]]) {
  test(`getLoggerService of the ${name} entry reads the service of the active configuration`, (t) => {
    t.mock.method(console, "warn", () => {});
    const { destination } = memory();

    assert.equal(entry.getLoggerService(), "unknown");
    process.env.SERVICE_NAME = "from-env";
    assert.equal(entry.getLoggerService(), "from-env");
    assert.equal(globalThis[STATE_KEY].configured, undefined);

    entry.configureLogger({ service: "one", base: { service: "base" }, destination });
    assert.equal(entry.getLoggerService(), "one");
    assert.equal(second.getLoggerService(), "one");

    entry.configureLogger({ service: "ignored", destination });
    assert.equal(entry.getLoggerService(), "one");

    entry.configureLogger({ service: "two", destination, force: true });
    assert.equal(entry.getLoggerService(), "two");
    assert.equal(second.getLoggerService(), "two");
  });
}

test("captureLogs gets the lines of the shared logger, its children and other copies", () => {
  const first = memory();
  const child = logger.child({ module: "orders" });
  configureLogger({ service: "app", level: "info", destination: first.destination });
  child.info("before");

  const capture = captureLogs({ service: "test", level: "trace", redact: { paths: ["nationalCode"] } });
  assert.equal(getLoggerService(), "test");

  logger.error(new Error("boom"));
  child.trace({ nationalCode: "0012345678", token: "secret" }, "from the child");
  second.logger.success("from a copy");
  browser.logger.info("from the browser build");

  const [error, fromChild, fromCopy, fromBrowser] = capture.entries;
  assert.equal(capture.entries.length, 4);
  assert.equal(error.level, "error");
  assert.equal(error.err.message, "boom");
  assert.equal(fromChild.level, "trace");
  assert.equal(fromChild.module, "orders");
  assert.equal(fromChild.nationalCode, "[REDACTED]");
  assert.equal(fromChild.token, "[REDACTED]");
  assert.equal(fromCopy.level, "success");
  assert.equal(fromBrowser.msg, "from the browser build");
  for (const { service } of capture.entries) assert.equal(service, "test");
  assert.deepEqual(messages(first.lines), ["before"]);

  capture.restore();
});

test("captureLogs has the defaults of the package and keeps its own destination", () => {
  process.env.SERVICE_NAME = "from-env";
  const other = memory();
  const capture = captureLogs({ destination: other.destination });

  logger.debug("line");
  assert.equal(capture.entries[0].service, "from-env");
  assert.equal(capture.entries[0].level, "debug");
  assert.equal(other.lines.length, 0);
  capture.restore();
});

test("restore puts the first configuration back", () => {
  const first = memory();
  const child = logger.child({ module: "orders" });
  configureLogger({ service: "app", level: "warn", destination: first.destination });
  const { configured } = globalThis[STATE_KEY];

  const capture = captureLogs({ service: "test", level: "trace" });
  child.trace("captured");
  capture.restore();

  assert.equal(globalThis[STATE_KEY].configured, configured);
  assert.equal(getLoggerService(), "app");
  assert.equal(logger.isLevelEnabled("info"), false);
  child.warn("after");
  assert.deepEqual(messages(capture.entries), ["captured"]);
  assert.deepEqual(first.lines.map(({ msg, service, module }) => [msg, service, module]), [["after", "app", "orders"]]);

  // A second restore does not undo what came later.
  configureLogger({ service: "later", destination: first.destination, force: true });
  capture.restore();
  assert.equal(getLoggerService(), "later");
});

test("restore without a configuration before leaves the logger unconfigured", () => {
  assert.equal(logger.isLevelEnabled("fatal"), true);
  const { fallbackLogger } = globalThis[STATE_KEY];
  assert.ok(fallbackLogger);

  const capture = captureLogs();
  logger.info("captured");
  capture.restore();

  assert.equal(globalThis[STATE_KEY].configured, undefined);
  assert.equal(globalThis[STATE_KEY].fallbackLogger, fallbackLogger);
  assert.deepEqual(messages(capture.entries), ["captured"]);

  const { destination } = memory();
  configureLogger({ service: "first", destination });
  assert.equal(getLoggerService(), "first");
});

test("nested captures restore in reverse order", () => {
  configureLogger({ service: "app", destination: memory().destination });
  const outer = captureLogs({ service: "outer" });
  const inner = captureLogs({ service: "inner" });

  logger.info("one");
  inner[Symbol.dispose]();
  assert.equal(getLoggerService(), "outer");
  logger.info("two");
  outer.restore();
  assert.equal(getLoggerService(), "app");

  assert.deepEqual(messages(inner.entries), ["one"]);
  assert.deepEqual(messages(outer.entries), ["two"]);
});

// `t.after` of `node:test` runs its hooks in the order in which they were added.
test("captures that end in another order never come back", () => {
  configureLogger({ service: "app", destination: memory().destination });
  const captures = ["a", "b", "c", "d"].map((service) => captureLogs({ service }));
  const [a, b, c, d] = captures;

  b.restore();
  a.restore();
  assert.equal(getLoggerService(), "d", "an ended outer capture does not end the active one");
  logger.info("active");
  d.restore();
  assert.equal(getLoggerService(), "c");
  c.restore();
  assert.equal(getLoggerService(), "app");

  assert.deepEqual(captures.map(({ entries }) => entries.length), [0, 0, 0, 1]);
});

test("configureLogger during a capture is ignored, and with force it ends with the capture", () => {
  configureLogger({ service: "first", destination: memory().destination });
  const forced = memory();
  const capture = captureLogs({ service: "test", level: "fatal" });

  configureLogger({ service: "app", destination: forced.destination });
  assert.equal(getLoggerService(), "test");
  assert.deepEqual(capture.entries.map(({ event }) => event), ["logger.reconfigure.ignored"]);

  configureLogger({ service: "app", destination: forced.destination, force: true });
  logger.info("forced");
  assert.deepEqual(messages(forced.lines), ["forced"]);
  capture.restore();
  assert.equal(getLoggerService(), "first");
});

test("a forced configuration never comes back after the captures, whichever ends first", () => {
  for (const order of ["ab", "ba"]) {
    configureLogger({ service: "app", destination: memory().destination, force: true });
    const { configured } = globalThis[STATE_KEY];
    const forced = memory();
    const a = captureLogs({ service: "a" });
    configureLogger({ service: "forced", destination: forced.destination, force: true });
    logger.info("one");
    const b = captureLogs({ service: "b" });

    if (order === "ab") {
      a.restore();
      assert.equal(getLoggerService(), "b", "the second capture stays active");
      logger.info("two");
      b.restore();
    } else {
      logger.info("two");
      b.restore();
      assert.equal(getLoggerService(), "forced");
      a.restore();
    }

    assert.equal(globalThis[STATE_KEY].configured, configured);
    assert.equal(getLoggerService(), "app");
    assert.deepEqual([a.entries, b.entries, forced.lines].map(messages), [[], ["two"], ["one"]]);
  }
});

test("a forced configuration in a nested capture lasts until that capture ends", () => {
  configureLogger({ service: "app", destination: memory().destination });
  const outer = captureLogs({ service: "outer" });
  const inner = captureLogs({ service: "inner" });

  configureLogger({ service: "forced", destination: memory().destination, force: true });
  outer.restore();
  assert.equal(getLoggerService(), "forced");
  inner.restore();
  assert.equal(getLoggerService(), "app");
});

test("clear empties the same array", () => {
  const capture = captureLogs();
  const { entries } = capture;

  logger.info("one");
  capture.clear();
  assert.equal(entries.length, 0);
  logger.info("two");
  assert.equal(capture.entries, entries);
  assert.deepEqual(messages(entries), ["two"]);
  capture.restore();
});
