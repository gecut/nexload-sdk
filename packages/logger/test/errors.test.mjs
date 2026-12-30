import assert from "node:assert/strict";
import { test } from "node:test";

import { createTestLogger } from "../dist/testing.js";
import { importCopy } from "./copies.mjs";
import { payloadPino } from "./siblings.mjs";

// The stack is there only outside production.
delete process.env.NODE_ENV;

const PHONE = "09120000000";
const QUERY = "select \"id\" from \"customers\" where \"phone\" = $1";

function createQueryError(params = [PHONE, "name"]) {
  return Object.assign(
    new Error(`Failed query: ${QUERY}\nparams: ${params}`, {
      cause: Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }),
    }),
    { query: QUERY, params },
  );
}

const lines = [];
const destination = { write: (line) => lines.push(line) };
const sdk = await importCopy("errors");
sdk.configureLogger({ service: "test", destination, force: true });
const payloadConfig = sdk.getPayloadLoggerConfig();
const payloadLogger = payloadPino()(payloadConfig.options, payloadConfig.destination);

function lineOf(call) {
  lines.length = 0;
  call();
  assert.equal(lines.length, 1);

  return lines[0];
}

const entryOf = (call) => JSON.parse(lineOf(call));

for (const [name, log] of [["SDK logger", sdk.logger], ["Payload's pino", payloadLogger]]) {
  test(`${name}: SQL parameters never reach a line`, () => {
    const queryError = createQueryError();

    for (const call of [
      () => log.error({ err: queryError }),
      () => log.error(queryError),
      () => log.error({ err: queryError }, "m"),
      () => log.error({ err: new Error("outer", { cause: queryError }) }),
      () => log.error({ err: new AggregateError([queryError]) }),
      () => log.error({ err: queryError.message }),
    ]) {
      const line = lineOf(call);
      assert.doesNotMatch(line, new RegExp(PHONE));
      assert.match(line, /Failed query: select/);
    }

    const { err, msg } = entryOf(() => log.error({ err: queryError }));
    assert.equal(msg, `Failed query: ${QUERY}`);
    assert.equal(err.message, msg);
    assert.equal(err.cause.code, "57014");
    assert.match(err.stack, /\$1\n {4}at /);
  });

  test(`${name}: a derived message has the cap of the error`, () => {
    const long = new Error("x".repeat(5000));

    assert.equal(entryOf(() => log.error({ err: long })).msg, "x".repeat(500));
    assert.equal(entryOf(() => log.error(long)).msg, "x".repeat(500));
    assert.equal(entryOf(() => log.error({ err: new Error("a") }, "explicit")).msg, "explicit");
    assert.equal(entryOf(() => log.error({ err: new Error("a"), msg: "own" })).msg, "own");
    assert.equal(entryOf(() => log.error({ err: new Error("100% %s %d") })).msg, "100% %s %d");
    assert.equal("msg" in entryOf(() => log.error({ err: null })), false);
    assert.equal("msg" in entryOf(() => log.error({ event: "a.b.c" })), false);
    // The stack repeats the message.
    assert.ok(lineOf(() => log.error({ err: long })).length < 4000);
  });
}

test("an err without a message gives the line no message", () => {
  for (const err of [{}, { code: "X1Y", status: 500 }, [1, "0912"]]) {
    assert.equal("msg" in entryOf(() => sdk.logger.error({ err, event: "a.b.c" })), false);
  }
  assert.equal(entryOf(() => sdk.logger.error({ err: { message: "m" } })).msg, "m");
  // Pino would write an object as it is, and would fail on the getter.
  assert.equal(entryOf(() => sdk.logger.error({ err: { message: { phone: PHONE } } })).msg, "[object Object]");
  assert.equal(entryOf(() => sdk.logger.error({ err: { get message() { throw new Error("no"); } }, event: "a.b.c" })).event, "a.b.c");
});

test("getPayloadLoggerConfig returns its hooks as a copy", () => {
  const { hooks } = sdk.getPayloadLoggerConfig().options;

  assert.equal(typeof hooks.logMethod, "function");
  delete hooks.logMethod;
  assert.equal(typeof sdk.getPayloadLoggerConfig().options.hooks.logMethod, "function");
});

function serialize(err) {
  const { logger, entries } = createTestLogger();

  logger.error({ err, event: "test.error.logged" });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].event, "test.error.logged");

  return entries[0].err;
}

test("keeps short safe codes, also those of PostgreSQL", () => {
  for (const code of ["23505", "40P01", "ECONNREFUSED"]) {
    const coded = Object.assign(new Error("m"), { code });

    assert.equal(serialize(coded).code, code);
    assert.equal(serialize(new Error("outer", { cause: coded })).cause.code, code);
  }
  for (const code of ["lower case!", "1234", "23505\n", 23505]) {
    assert.equal("code" in serialize(Object.assign(new Error("m"), { code })), false);
  }
});

test("reads an object with a message like an error and copies nothing else", () => {
  const remote = { code: "X1", message: "real reason", name: "RemoteError", phone: "0912", stack: "at 0912" };

  assert.deepEqual(serialize(remote), { type: "RemoteError", message: "real reason", code: "X1" });
  assert.deepEqual(serialize({ message: "real reason" }), { type: "object", message: "real reason" });
  assert.deepEqual(
    serialize({ message: "outer", cause: remote }),
    { type: "object", message: "outer", cause: { type: "RemoteError", message: "real reason", code: "X1" } },
  );
  assert.equal(serialize({ message: "m", name: "n".repeat(300) }).type.length, 100);
});

test("other values keep their type and a capped text", () => {
  assert.deepEqual(serialize("x".repeat(501)), { type: "string", message: "x".repeat(500) });
  assert.deepEqual(serialize(undefined), undefined);
  assert.deepEqual(serialize(null), { type: "object", message: "null" });
  assert.deepEqual(serialize(42), { type: "number", message: "42" });
});

test("shows at most three errors of an AggregateError", () => {
  const errors = ["A1", "A2", "A3", "A4"].map((code) => Object.assign(new TypeError(`failed ${code}`), { code }));
  const err = serialize(new AggregateError(errors));

  assert.equal(err.type, "AggregateError");
  assert.deepEqual(
    err.errors.map(({ type, message, code }) => ({ type, message, code })),
    ["A1", "A2", "A3"].map((code) => ({ type: "TypeError", message: `failed ${code}`, code })),
  );
  assert.equal("errors" in serialize(Object.assign(new Error("m"), { errors })), false);
});

test("nested AggregateErrors and causes stop at the same depth", () => {
  const nest = (inner) => new AggregateError([inner], "level", { cause: inner });
  const err = serialize(nest(nest(nest(new Error("too deep")))));

  for (const second of [err.cause, err.errors[0]]) {
    for (const third of [second.cause, second.errors[0]]) {
      assert.equal(third.message, "level");
      assert.equal("cause" in third, false);
      assert.equal("errors" in third, false);
    }
  }
});

function throwing(target, ...keys) {
  for (const key of keys) {
    Object.defineProperty(target, key, { enumerable: true, get() { throw new Error("getter"); } });
  }

  return target;
}

test("a malformed error still gives a line", () => {
  const selfCaused = new Error("self");
  selfCaused.cause = selfCaused;
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();

  assert.equal(serialize(Object.assign(new Error("m"), { message: { text: "a" } })).message, "[object Object]");
  assert.equal(serialize(Object.assign(new Error("m"), { message: undefined })).message, "");
  assert.equal(serialize(Object.assign(new Error("m"), { message: Object.create(null) })).type, "Error");
  assert.equal(serialize(throwing(new Error("m"), "message")).type, "Error");
  assert.equal(serialize(Object.create(null)).type, "object");
  assert.equal(serialize(selfCaused).cause.cause.message, "self");
  assert.deepEqual(serialize(throwing({ message: "kept" }, "code", "name", "cause")), { type: "object", message: "kept" });
  assert.equal(serialize(throwing(new Error("kept"), "code", "name", "cause", "stack")).message, "kept");
  assert.equal(serialize(throwing(new AggregateError([], "kept"), "errors")).message, "kept");
  assert.equal(serialize(Object.assign(new AggregateError([], "kept"), { errors: revoked })).message, "kept");
  assert.equal(serialize(new AggregateError([revoked], "kept")).message, "kept");
  assert.deepEqual(serialize(revoked), { type: "Error", message: "[unserializable error]" });
});

test("a parameter that looks like a stack frame does not reach the stack", () => {
  const { stack } = serialize(createQueryError(["\n    at ", PHONE, "$&"]));

  assert.doesNotMatch(stack, new RegExp(PHONE));
  assert.match(stack, /^Error: Failed query: .*\$1\n {4}at .*errors\.test\.mjs/);
});

test("a stack that no longer holds the message loses the parameters too", () => {
  const renamed = createQueryError();
  // Reading the stack fixes its text, so it keeps the first message.
  renamed.stack += `\nCaused by: ${createQueryError().stack}`;
  renamed.message = "wrapped";
  const { message, stack } = serialize(renamed);

  assert.equal(message, "wrapped");
  assert.doesNotMatch(stack, new RegExp(PHONE));
  assert.equal(stack.match(/Failed query:/g).length, 2);
  assert.match(stack, /\$1\n {4}at /);
});
