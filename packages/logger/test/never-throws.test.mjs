import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

import { configureLogger, getPayloadLoggerConfig } from "../dist/index.js";
import { createTestLogger } from "../dist/testing.js";
import { payloadPino } from "./siblings.mjs";

const LEVELS = ["trace", "debug", "info", "success", "warn", "error", "fatal"];
const UNSERIALIZABLE = "[unable to serialize]";

/** Each kind of logger that has the protections, with the same options. */
const kinds = {
  "the SDK logger": (options) => configureLogger({ service: "s", force: true, ...options }),
  "createTestLogger": (options) => createTestLogger(options).logger,
  "Payload's pino": (options) => {
    configureLogger({ service: "s", force: true, ...options });

    const config = getPayloadLoggerConfig();

    return payloadPino()(config.options, config.destination);
  },
};

/** `createTestLogger` has its own destination, so its entries are the output. */
function create(kind, options = {}) {
  if (kind === "createTestLogger") return createTestLogger({ level: "trace", ...options });

  const entries = [];
  const destination = { write: (line) => { entries.push(JSON.parse(line)); } };

  return { logger: kinds[kind]({ level: "trace", destination, ...options }), entries };
}

/** Fields with a property that cannot be read. */
function withThrowingGetter(fields) {
  return Object.defineProperty({ ...fields }, "bad", { enumerable: true, get() { throw new Error("getter"); } });
}

for (const kind of Object.keys(kinds)) {
  test(`${kind}: a throwing getter in the fields still leaves a line`, () => {
    const { logger, entries } = create(kind);

    logger.error(withThrowingGetter({ event: "a.b.c" }), "original");

    assert.equal(entries.length, 1);
    const [{ level, event, msg, err }] = entries;
    assert.deepEqual({ level, event, msg, message: err.message }, {
      level: "error", event: "logger.write.failed", msg: "original", message: "getter",
    });
  });

  test(`${kind}: a failed line has a message of its own if the call has none`, () => {
    const { logger, entries } = create(kind);

    logger.warn(withThrowingGetter({}));
    logger.info({ get err() { throw new Error("getter"); } });

    assert.deepEqual(entries.map(({ level, event, msg }) => [level, event, msg]), [
      ["warn", "logger.write.failed", "Log record could not be written"],
      ["info", "logger.write.failed", "Log record could not be written"],
    ]);
  });

  test(`${kind}: the line after a failed one is written as usual`, () => {
    const { logger, entries } = create(kind);

    logger.error(withThrowingGetter({ token: "t" }), "first");
    logger.info({ event: "a.b.c", token: "t" }, "second");

    assert.equal(entries.length, 2);
    assert.equal(entries[1].event, "a.b.c");
    assert.equal(entries[1].token, "[REDACTED]");
  });

  test(`${kind}: child bindings that throw`, () => {
    const { logger, entries } = create(kind);

    // The very first child of a logger that Payload built is made by pino alone.
    logger.child({});
    logger.child(withThrowingGetter({ module: "m", token: "t" })).warn({ event: "a.b.c" }, "x");

    assert.equal(entries.length, 1);
    const [{ module, bad, token, event, msg }] = entries;
    assert.deepEqual({ module, bad, token, event, msg }, {
      module: "m", bad: UNSERIALIZABLE, token: "[REDACTED]", event: "a.b.c", msg: "x",
    });
  });

  test(`${kind}: a binding that pino cannot censor does not hide the others`, () => {
    // With two paths that meet in a value, pino writes the censor into the frozen object.
    const { logger, entries } = create(kind, { redact: { paths: ["customer.address.zip", "customer.*.geo.lat"] } });
    const customer = Object.freeze({ address: Object.freeze({ zip: "1", geo: Object.freeze({ lat: 1 }) }) });

    logger.child({});
    const child = logger.child({ module: "m", customer });
    child.warn({ event: "a.b.c" }, "x");
    child.warn({ event: "a.b.d" }, "y");

    assert.deepEqual(entries.map(({ module, customer: value, event }) => [module, value, event]), [
      ["m", UNSERIALIZABLE, "a.b.c"], ["m", UNSERIALIZABLE, "a.b.d"],
    ]);
  });

  test(`${kind}: a field that pino cannot censor still leaves a line`, () => {
    const { logger, entries } = create(kind, { redact: { paths: ["customer.address.zip", "customer.*.geo.lat"] } });
    const customer = Object.freeze({ address: Object.freeze({ zip: "secret-zip", geo: Object.freeze({ lat: 1 }) }) });

    logger.warn({ customer }, "x");

    assert.equal(entries.length, 1);
    assert.equal(entries[0].event, "logger.write.failed");
    assert.doesNotMatch(JSON.stringify(entries), /secret-zip/);
  });

  test(`${kind}: a custom wildcard path and a class that shadows a getter`, () => {
    const { logger, entries } = create(kind, { redact: { paths: ["*.iban"] } });

    class Account {
      constructor() {
        Object.defineProperty(this, "label", { value: "own", enumerable: true });
      }

      get label() {
        return "prototype";
      }
    }
    logger.info({ account: new Account() }, "x");

    assert.equal(entries.length, 1);
    assert.equal(entries[0].msg, "x");
  });

  if (kind !== "the SDK logger") {
    test(`${kind}: setBindings with a binding that throws`, () => {
      const { logger, entries } = create(kind);

      logger.info("first");
      logger.setBindings(withThrowingGetter({ module: "m", token: "t" }));
      logger.info("second");

      const [, { module, bad, token }] = entries;
      assert.deepEqual({ module, bad, token }, { module: "m", bad: UNSERIALIZABLE, token: "[REDACTED]" });
    });

    test(`${kind}: a format argument without a text form still leaves a line`, () => {
      const { logger, entries } = create(kind);

      logger.info("user %s", Object.create(null));

      assert.deepEqual(entries.map(({ event, msg }) => [event, msg]), [["logger.write.failed", "user %s"]]);
    });

    test(`${kind}: wrong options for a child are still an error`, () => {
      const { logger } = create(kind);

      logger.child({});
      assert.throws(() => logger.child({ module: "m" }, { level: "unknown" }), /unknown/);
    });
  }

  if (kind === "createTestLogger") continue;

  test(`${kind}: a destination that throws`, () => {
    let writes = 0;
    const { logger } = create(kind, { destination: { write() { writes++; throw new Error("EPIPE"); } } });
    const levels = LEVELS.filter((level) => typeof logger[level] === "function");

    for (const level of levels) {
      logger[level]({ event: "a.b.c" }, "x");
      logger.child({ module: "m" })[level](new Error("x"));
    }
    assert.ok(writes >= levels.length * 2);
  });
}

test("a second configuration does not throw if the destination does", () => {
  configureLogger({ service: "s", force: true, destination: { write() { throw new Error("EPIPE"); } } });
  configureLogger({ service: "s" });
});

test("a destination that logs its own failure and throws ends", () => {
  let writes = 0;
  const logger = configureLogger({
    service: "s",
    level: "info",
    force: true,
    destination: {
      write() {
        // The limit keeps a failure of this test short: without a guard the calls double at each level.
        if (++writes > 20_000) return;
        if (depth < 20) {
          depth++;
          logger.error({ event: "a.b.c" }, "write failed");
          depth--;
        }
        throw new Error("EPIPE");
      },
    },
  });
  let depth = 0;

  logger.info("x");

  assert.ok(writes < 1000, `${writes} writes`);
});

test("bindings that cannot be listed do not throw", () => {
  const { logger, entries } = create("the SDK logger");
  const { proxy, revoke } = Proxy.revocable({}, {});

  revoke();
  logger.child({ module: "m" }).child(proxy).info("x");
  logger.info(proxy, "y");

  assert.deepEqual(entries.map(({ module, msg }) => [module, msg]), [["m", "x"], [undefined, "y"]]);
});

test("a disabled level creates no pino child", () => {
  const { logger, entries } = create("the SDK logger", { level: "info" });
  let count = 0;
  const child = logger.child({ ctx: { toJSON() { count++;

 return 1; } } });

  child.trace({}, "m");
  assert.equal(child.isLevelEnabled("trace"), false);
  assert.equal(child.isLevelEnabled("info"), true);
  assert.equal(count, 0);

  child.info("m");
  assert.ok(count > 0);
  assert.equal(entries[0].ctx, 1);
});

test("a disabled level reads no field", () => {
  const { logger, entries } = create("the SDK logger", { level: "info" });
  let reads = 0;

  logger.debug({ get value() { reads++;

 return 1; } }, "m");

  assert.equal(reads, 0);
  assert.deepEqual(entries, []);
});

test("children follow a forced change of the level, also after a disabled call", () => {
  const { logger, entries } = create("the SDK logger", { level: "info" });
  const child = logger.child({ module: "m" });

  child.debug("dropped");
  child.info("kept");

  const next = create("the SDK logger", { level: "debug" });
  assert.equal(child.isLevelEnabled("debug"), true);
  child.debug("now kept");

  const last = create("the SDK logger", { level: "error" });
  assert.equal(child.isLevelEnabled("warn"), false);
  child.warn("dropped");

  assert.deepEqual(entries.map(({ msg }) => msg), ["kept"]);
  assert.deepEqual(next.entries.map(({ msg, module }) => [msg, module]), [["now kept", "m"]]);
  assert.deepEqual(last.entries, []);
});

test("fatal is written before process.exit", () => {
  const entry = new URL("../dist/index.js", import.meta.url).href;
  const script = `
    import { configureLogger } from ${JSON.stringify(entry)};
    configureLogger({ service: "s" }).fatal({ event: "app.lifecycle.stopped" }, "bye");
    process.exit(1);
  `;
  let failure;

  try {
    execFileSync(process.execPath, ["--input-type=module", "--eval", script], {
      encoding: "utf8", env: { ...process.env, NODE_ENV: "production" },
    });
  } catch (error) {
    failure = error;
  }

  assert.equal(failure?.status, 1);
  const { level, event, msg, service } = JSON.parse(failure.stdout);
  assert.deepEqual({ level, event, msg, service }, {
    level: "fatal", event: "app.lifecycle.stopped", msg: "bye", service: "s",
  });
});

test("the browser build does not throw either", async (t) => {
  const browser = await import("../dist/index.browser.js");
  const write = t.mock.method(console, "error", () => {});

  browser.configureLogger({ service: "s", force: true });
  browser.logger.child(withThrowingGetter({ module: "m" })).error("first");
  browser.logger.error(withThrowingGetter({ event: "a.b.c" }), "original");

  const [first, second] = write.mock.calls.map((call) => call.arguments[0]);
  assert.equal(first.module, "m");
  assert.equal(first.bad, UNSERIALIZABLE);
  assert.equal(second.event, "logger.write.failed");
  assert.equal(second.msg, "original");
  assert.equal(second.err.message, "getter");

  write.mock.mockImplementation(() => { throw new Error("console"); });
  browser.logger.error("x");
});
