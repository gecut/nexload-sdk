import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

import * as browser from "../dist/index.browser.js";
import { nextRequire, payloadPino } from "./siblings.mjs";

const { build } = createRequire(new URL("../../../tools/bundler/package.json", import.meta.url))("esbuild");
const entry = fileURLToPath(new URL("../dist/index.browser.js", import.meta.url));
const state = Symbol.for("@nexload-sdk/logger/state");
const METHODS = ["trace", "debug", "info", "log", "warn", "error"];

/**
 * Bundles a client like an application does, and runs it in a realm that has only the given globals.
 * Gives the lines of the console. The neutral platform keeps esbuild from its own replacement of `NODE_ENV`.
 */
async function runClient(source, { define, globals } = {}) {
  const lines = [];
  const record = (method) => [method, (...args) => { lines.push({ method, record: args[0] }); }];
  const { outputFiles: [bundle] } = await build({
    stdin: { contents: `import { logger, configureLogger } from ${JSON.stringify(entry)};\n${source}`, resolveDir: "." },
    bundle: true, write: false, format: "iife", platform: "neutral", target: "es2022", logLevel: "silent", define,
  });

  runInContext(bundle.text, createContext({ console: Object.fromEntries(METHODS.map(record)), crypto, ...globals }));

  return lines;
}

const client = `
  logger.debug("debug line");
  logger.info("info line");
  logger.error({ err: new Error("outer", { cause: new Error("inner") }) }, "failed");
`;

test("a client bundled for production logs from info on and shows no stack", async () => {
  const lines = await runClient(client, { define: { "process.env.NODE_ENV": '"production"' } });

  assert.deepEqual(lines.map(({ record }) => record.msg), ["info line", "failed"]);

  const { err } = lines[1].record;
  assert.equal(err.message, "outer");
  assert.equal(err.stack, undefined);
  assert.equal(err.cause.message, "inner");
  assert.equal(err.cause.stack, undefined);
});

test("a client without a replacement and without a process global logs like in development", async () => {
  const lines = await runClient(client);

  assert.deepEqual(lines.map(({ record }) => record.msg), ["debug line", "info line", "failed"]);
  assert.equal(typeof lines[2].record.err.stack, "string");
  assert.equal(typeof lines[2].record.err.cause.stack, "string");
  assert.equal(lines[0].record.service, "unknown");
});

test("a client reads the environment of a process global", async () => {
  const process = { env: { LOG_LEVEL: " ERROR ", SERVICE_NAME: "shop", RELEASE: "r1" } };
  const lines = await runClient('logger.warn("warn line"); logger.error("error line");', { globals: { process } });

  assert.deepEqual(lines.map(({ record: { msg, service, release } }) => [msg, service, release]), [["error line", "shop", "r1"]]);

  const production = await runClient(client, { globals: { process: { env: { NODE_ENV: "production", LOG_LEVEL: "loud" } } } });
  assert.deepEqual(production.map(({ record }) => record.msg), ["info line", "failed"]);
});

test("a process global without an environment does not break a log call", async () => {
  const lines = await runClient(client, { globals: { process: {} } });

  assert.deepEqual(lines.map(({ record }) => record.msg), ["debug line", "info line", "failed"]);
});

/** Records the console, and gives the browser build a configuration of its own for the time of a test. */
function capture(t, options = {}) {
  const lines = [];
  const previous = globalThis[state];

  for (const method of METHODS) t.mock.method(console, method, (record) => { lines.push({ method, record }); });
  delete globalThis[state];
  t.after(() => { globalThis[state] = previous; });
  if (options) browser.configureLogger({ service: "web", level: "trace", ...options });

  return { logger: browser.logger, lines, last: () => lines.at(-1).record };
}

test("each level reaches its console method with its label", (t) => {
  const { logger, lines } = capture(t);

  for (const level of ["trace", "debug", "info", "success", "warn", "error", "fatal"]) logger[level]({ event: "a.b.c" }, "m");

  assert.deepEqual(lines.map(({ method, record: { level, msg, event } }) => [method, level, msg, event]), [
    ["trace", "trace", "m", "a.b.c"],
    ["debug", "debug", "m", "a.b.c"],
    ["info", "info", "m", "a.b.c"],
    ["log", "success", "m", "a.b.c"],
    ["warn", "warn", "m", "a.b.c"],
    ["error", "error", "m", "a.b.c"],
    ["error", "fatal", "m", "a.b.c"],
  ]);
});

test("a disabled level writes nothing and reads no field", (t) => {
  const { logger, lines } = capture(t, { level: "warn" });
  const fields = { get secret() { return assert.fail("The field was read"); } };

  logger.info(fields, "m");
  logger.child({ module: "x" }).success(fields, "m");

  assert.deepEqual(lines, []);
  assert.equal(logger.isLevelEnabled("success"), false);
  assert.equal(logger.child({}).isLevelEnabled("warn"), true);
});

test("a frozen object is logged, and its error is serialized", (t) => {
  const { logger, last } = capture(t);
  const err = Object.freeze(new TypeError("x"));

  logger.error(Object.freeze({ err }), "m");
  assert.equal(last().msg, "m");
  assert.deepEqual([last().err.type, last().err.message], ["TypeError", "x"]);

  logger.child(Object.freeze({ err, module: "a" })).error("m");
  assert.equal(last().msg, "m");
  assert.deepEqual([last().err.type, last().err.message, last().module], ["TypeError", "x", "a"]);
});

test("the caller's object keeps its error", (t) => {
  const { logger, last } = capture(t);
  const err = new Error("x");
  const fields = { err };

  logger.error(fields);
  assert.equal(last().err.message, "x");
  assert.equal(fields.err, err);

  const child = logger.child(fields);

  for (const msg of ["first", "second"]) {
    child.error(msg);
    assert.deepEqual([last().err.type, last().err.message], ["Error", "x"]);
  }
  assert.equal(fields.err, err);
});

test("whatever is under err is serialized as on Node", (t) => {
  const { logger, last } = capture(t);

  logger.error(new Error("direct"));
  assert.equal(last().err.message, "direct");
  logger.error({ err: "text" }, "m");
  assert.deepEqual(last().err, { type: "string", message: "text" });
  logger.error({ err: null }, "m");
  assert.deepEqual(last().err, { type: "object", message: "null" });
  logger.error({ err: undefined }, "m");
  assert.equal(last().err, undefined);
  logger.child({ err: new Error("outer") }).error({ err: new Error("inner") }, "m");
  assert.equal(last().err.message, "inner");
  logger.error({ err: new AggregateError([new Error("a"), "b"], "all") }, "m");
  assert.deepEqual(last().err.errors.map(({ message }) => message), ["a", "b"]);
});

test("the parameters of a failed query are not in the record", (t) => {
  const { logger, last } = capture(t);
  const cause = Object.assign(new Error("duplicate key"), { code: "23505", detail: "Key (phone)=(s3cret) exists" });
  const err = new Error("Failed query: insert into t values ($1)\nparams: s3cret", { cause });

  for (const fields of [{ err }, { error: err }, err]) {
    logger.error(fields, "m");

    const record = last();
    const serialized = record.err ?? record.error;
    assert.equal(serialized.message, "Failed query: insert into t values ($1)");
    assert.equal(serialized.cause.code, "23505");
    assert.doesNotMatch(JSON.stringify(record), /s3cret/);
  }
});

test("a line that cannot be written is replaced by one that can", (t) => {
  const { logger, lines } = capture(t);
  const broken = () => Object.defineProperty({ event: "a.b.c" }, "bad", {
    enumerable: true, get() { throw new Error("getter"); },
  });
  const summary = ({ method, record: { event, msg, err, module, bad } }) => [method, event, msg, err?.message, module, bad];

  logger.warn(broken(), "original");
  logger.child({ module: "x" }).error(broken());
  logger.child({ module: "x" }).child(broken()).info("child line");

  assert.deepEqual(lines.map(summary), [
    ["warn", "logger.write.failed", "original", "getter", undefined, undefined],
    ["error", "logger.write.failed", "Log record could not be written", "getter", "x", undefined],
    ["info", "a.b.c", "child line", undefined, "x", "[unable to serialize]"],
  ]);
});

test("a console that throws does not reach the caller", (t) => {
  capture(t, null);
  t.mock.method(console, "error", () => { throw new Error("console"); });
  browser.configureLogger({ service: "web" });

  assert.doesNotThrow(() => { browser.logger.error("m"); });
  assert.doesNotThrow(() => { browser.logger.child({ module: "x" }).error({ a: 1 }, "m"); });
});

class Account {
  id = 1;
  phone = "s3cret";
}

const redactionCases = {
  "a top-level key": [{ phone: "s3cret", id: 1 }, { phone: "[REDACTED]", id: 1 }],
  "a key one level below": [{ user: { token: "s3cret", id: 1 } }, { user: { token: "[REDACTED]", id: 1 } }],
  "the headers of a request": [
    { req: { headers: { authorization: "s3cret", cookie: "s3cret", host: "h" }, body: "s3cret" } },
    { req: { headers: { authorization: "[REDACTED]", cookie: "[REDACTED]", host: "h" }, body: "[REDACTED]" } },
  ],
  "headers without a request": [
    { headers: { authorization: "s3cret", host: "h" }, body: "s3cret" },
    { headers: { authorization: "[REDACTED]", host: "h" }, body: "[REDACTED]" },
  ],
  "a URL": [{ url: new URL("https://a.example/x") }, { url: "https://a.example/x" }],
  "a class instance": [{ account: new Account() }, { account: { id: 1, phone: "[REDACTED]" } }],
};

const COMMON_KEYS = new Set(["time", "level", "service", "release", "pid", "msg"]);

/** The fields of a record as plain values, without what each record has. */
function plainFields(record) {
  const fields = JSON.parse(JSON.stringify(record));

  return Object.fromEntries(Object.entries(fields).filter(([key]) => !COMMON_KEYS.has(key)));
}

for (const [name, [fields, expected]] of Object.entries(redactionCases)) {
  test(`${name} is censored in fields, bindings and the base`, (t) => {
    const { logger, last } = capture(t);
    const before = JSON.stringify(fields);

    logger.info(fields, "m");
    assert.deepEqual(plainFields(last()), expected);
    logger.child(fields).info("m");
    assert.deepEqual(plainFields(last()), expected);
    browser.configureLogger({ service: "web", level: "info", base: fields, force: true });
    logger.info("m");
    assert.deepEqual(plainFields(last()), expected);
    assert.equal(JSON.stringify(fields), before);
  });
}

test("the redaction options work, and the record has nothing else", (t) => {
  const { logger, last } = capture(t);
  const fields = { phone: "p", user: { phone: "p", iban: "i" }, order: { lines: { code: "c" } } };
  const print = (redact) => {
    browser.configureLogger({ service: "web", level: "info", redact, force: true });
    logger.child({ customer: { iban: "i" } }).info(fields, "m");

    return last();
  };
  const customer = { iban: "i" };

  assert.deepEqual(plainFields(print({ censor: "#" })), {
    customer, phone: "#", user: { phone: "#", iban: "i" }, order: { lines: { code: "c" } },
  });
  assert.deepEqual(plainFields(print({ replaceDefaults: true })), { customer, ...fields });
  assert.deepEqual(plainFields(print({ paths: ["*.iban", "order.lines.code"], censor: "#" })), {
    customer: { iban: "#" }, phone: "#", user: { phone: "#", iban: "#" }, order: { lines: { code: "#" } },
  });
  assert.deepEqual(plainFields(print({ paths: ["user.iban"], replaceDefaults: true })), {
    customer, phone: "p", user: { phone: "p", iban: "[REDACTED]" }, order: { lines: { code: "c" } },
  });
  assert.equal("restore" in print(undefined), false);
  assert.equal("restore" in print({ replaceDefaults: true }), false);
  assert.deepEqual(fields, { phone: "p", user: { phone: "p", iban: "i" }, order: { lines: { code: "c" } } });
});

test("a custom path reaches a serialized error, not the error of the caller", (t) => {
  const { logger, last } = capture(t, { redact: { paths: ["err.message", "err.stack"] } });
  const err = new Error("s3cret");

  logger.error({ err }, "m");
  assert.deepEqual([last().err.message, last().err.stack], ["[REDACTED]", "[REDACTED]"]);
  assert.equal(err.message, "s3cret");
});

test("a second configuration is ignored with a warning, or replaces the first with force", (t) => {
  const { logger, lines, last } = capture(t, { level: "error", service: "first" });

  assert.equal(browser.configureLogger({ service: "second" }), browser.configureLogger({ service: "second" }));
  assert.deepEqual(lines.map(({ method, record: { service, event } }) => [method, service, event]), [
    ["warn", "first", "logger.reconfigure.ignored"],
    ["warn", "first", "logger.reconfigure.ignored"],
  ]);

  const child = logger.child({ module: "x" });
  child.error("m");
  browser.configureLogger({ service: "second", force: true, base: { region: "r" }, instance: "i", environment: "e", release: "1" });
  child.error("m");

  const { service, region, instance, environment, release, module, time } = last();
  assert.deepEqual({ service, region, instance, environment, release, module }, {
    service: "second", region: "r", instance: "i", environment: "e", release: "1", module: "x",
  });
  assert.equal(new Date(time).toISOString(), time);
});

test("an error that cannot be read still gives a record", (t) => {
  const { logger, last } = capture(t);
  const throwing = { get() { throw new Error("getter"); } };
  const unreadable = Object.defineProperties(new Error("x"), { message: throwing, name: throwing, stack: throwing, cause: throwing });

  logger.error({ err: unreadable, event: "a.b.c" }, "m");
  assert.deepEqual(last().err, { type: "Error", message: "" });
  assert.equal(last().event, "a.b.c");

  const all = Object.defineProperty(new AggregateError([], "all"), "errors", throwing);
  logger.error({ err: all }, "m");
  assert.equal(last().err.message, "all");

  logger.error({ err: Object.create(null) }, "m");
  assert.deepEqual(last().err, { type: "object", message: "[unserializable error]" });

  const changed = new Error("Failed query: select 1\nparams: s3cret");
  // The stack is text from its first read on, so it keeps the first message.
  assert.match(changed.stack, /s3cret/);
  changed.message = "changed";
  logger.error({ err: changed }, "m");
  assert.equal(last().err.message, "changed");
  assert.match(last().err.stack, /Failed query: select 1\n {4}at /);
  assert.doesNotMatch(last().err.stack, /s3cret/);
});

test("Payload writes JSON lines with the options of the browser build", (t) => {
  capture(t, { service: "worker" });

  const lines = [];
  const log = payloadPino()(browser.getPayloadLoggerConfig().options, { write: (line) => { lines.push(JSON.parse(line)); } });

  log.child({ phone: "s3cret" }).info({ event: "a.b.c" }, "m");
  log.error({ get bad() { throw new Error("getter"); } }, "original");

  const [{ level, service, phone, time }, failed] = lines;
  assert.deepEqual({ level, service, phone }, { level: "info", service: "worker", phone: "[REDACTED]" });
  assert.equal(new Date(time).toISOString(), time);
  assert.deepEqual([failed.event, failed.msg, failed.err.message], ["logger.write.failed", "original", "getter"]);
});

test("the browser gives the options for Payload like Node", (t) => {
  capture(t, null);
  assert.equal(typeof browser.getPayloadLoggerConfig().options.base.service, "string");
  browser.configureLogger({ service: "web", level: "success", redact: { paths: ["a.b"] } });

  const { options } = browser.getPayloadLoggerConfig();
  assert.equal(options.base.service, "web");
  assert.equal(options.level, "warn");
  assert.deepEqual(options.redact.paths, ["a.b"]);
});

test("a valid trace id is reused, and a new one is a UUID", () => {
  const { resolveTraceId, TRACE_HEADER } = browser;

  assert.equal(resolveTraceId({ [TRACE_HEADER]: "abcd1234-ef" }), "abcd1234-ef");
  assert.equal(resolveTraceId(new Headers({ [TRACE_HEADER]: "abcd1234-ef" })), "abcd1234-ef");

  for (const headers of [{}, new Headers(), { [TRACE_HEADER]: "short" }, { [TRACE_HEADER]: "not valid!" }]) {
    assert.match(resolveTraceId(headers), /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  }
});

const fixtureOf = (name) => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));

/** Runs the fixture in the Edge runtime of Next.js, bundled like a route of it. */
async function runInEdgeRuntime(file) {
  const { outputFiles: [bundle] } = await build({
    entryPoints: [file], bundle: true, write: false, format: "iife", platform: "browser", conditions: ["edge-light"], logLevel: "silent",
  });
  const runtime = nextRequire().resolve("next/dist/compiled/edge-runtime");
  const code = `const { EdgeRuntime } = require(${JSON.stringify(runtime)}); new EdgeRuntime().evaluate(require("fs").readFileSync(0, "utf8"));`;

  return execFileSync(process.execPath, ["--eval", code], { input: bundle.text, encoding: "utf8" });
}

const linesOf = (output) => output.split(/^(?=\{(?: |$))/m).filter(Boolean);

for (const [runtime, run] of [
  ["Node", (file) => execFileSync(process.execPath, [file], { encoding: "utf8" })],
  ["the Edge runtime of Next.js", runInEdgeRuntime],
]) {
  test(`the console of ${runtime} prints no sensitive value of a web object`, async () => {
    const lines = linesOf(await run(fixtureOf("console-values.mjs")));

    assert.equal(lines.length, 24);
    for (const line of lines) {
      assert.doesNotMatch(line, /s3cret/);
      // The other values must not be lost together with the sensitive one.
      if (!line.includes("record: ")) assert.match(line, /\[REDACTED\]/);
      if (!line.includes("record: ")) assert.match(line, /kept/);
    }
  });

  test(`the console of ${runtime} prints each line of a path that finds nothing in a value`, async () => {
    const lines = linesOf(await run(fixtureOf("console-paths.mjs")));

    assert.equal(lines.length, 13 * 21);
    for (const line of lines) {
      assert.doesNotMatch(line, /logger\.write\.failed/);
      // The path `*.*` censors all that it finds.
      if (line.includes("kept: ") && !line.includes("*.*: ")) {
        // The console of Node, and that of Bun, does not print the headers of a deep response.
        assert.match(line.replace(/kept: .*/, ""), line.includes(": response") ? /kept|headers: \[Object(?: \.{3})?\]/ : /kept|2020-02-02T/);
      }
    }
  });
}

test("a web object with a sensitive value is printed as a plain object, without the parts of the runtime", (t) => {
  const { logger, last } = capture(t, { redact: { paths: ["*.x-key"] } });
  const headers = () => new Headers({ authorization: "s3cret", host: "h" });
  const censored = { authorization: "[REDACTED]", host: "h" };
  const query = new URLSearchParams("token=s3cret&tag=a&tag=b");
  const req = new Request("http://a.example/x", { headers: headers() });
  const form = new FormData();

  form.append("password", "s3cret");
  form.append("name", "n");

  for (const [fields, written] of [
    [{ headers: headers() }, { headers: censored }],
    [{ headers: new Headers({ "set-cookie": "s3cret", host: "h" }) }, { headers: { "set-cookie": "[REDACTED]", host: "h" } }],
    [{ req }, { req: { method: "GET", url: "http://a.example/x", headers: censored } }],
    [{ incoming: req }, { incoming: { method: "GET", url: "http://a.example/x", headers: censored } }],
    [{ res: new Response(null, { status: 204, headers: headers() }) }, { res: { status: 204, url: "", headers: censored } }],
    [{ res: new Response(null, { headers: { "set-cookie": "s3cret" } }) }, { res: { status: 200, url: "", headers: { "set-cookie": "[REDACTED]" } } }],
    [{ req: { id: 1, headers: headers() } }, { req: { id: 1, headers: censored } }],
    [{ query }, { query: { token: "[REDACTED]", tag: ["a", "b"] } }],
    [{ form }, { form: { password: "[REDACTED]", name: "n" } }],
    [{ user: new Map([["phone", "s3cret"], ["id", 1]]) }, { user: { phone: "[REDACTED]", id: 1 } }],
    [{ a: new Headers({ "x-key": "s3cret", host: "h" }) }, { a: { "x-key": "[REDACTED]", host: "h" } }],
  ]) {
    logger.info(fields, "m");
    assert.deepEqual(plainFields(last()), written);
    logger.child(fields).info("m");
    assert.deepEqual(plainFields(last()), written);
  }
  assert.equal(req.headers.get("authorization"), "s3cret");
  assert.equal(query.get("token"), "s3cret");
});

test("headers with a toJSON, like all headers on Bun, show no set-cookie in a console", (t) => {
  class JsonHeaders extends Headers {
    toJSON() {
      return { ...Object.fromEntries(this), "set-cookie": this.getSetCookie() };
    }
  }
  const headers = new JsonHeaders([["set-cookie", "s3cret=1"], ["set-cookie", "s3cret=2"], ["host", "h"]]);
  const censored = { "set-cookie": "[REDACTED]", host: "h" };
  const req = { id: 1, headers };

  for (const paths of [[], ["*.iban"], ["*.*.iban"]]) {
    const { logger, last } = capture(t, { redact: { paths } });

    logger.info({ headers, incoming: headers, req }, "m");
    assert.deepEqual(plainFields(last()), { headers: censored, incoming: censored, req: { id: 1, headers: censored } });
  }
  assert.deepEqual(headers.getSetCookie(), ["s3cret=1", "s3cret=2"]);

  const { logger, last } = capture(t, { redact: { paths: ["a.b"], replaceDefaults: true } });

  logger.info({ headers }, "m");
  assert.deepEqual(last().headers["set-cookie"], ["s3cret=1", "s3cret=2"]);
});

test("a web object without a sensitive value reaches the console as it is", (t) => {
  const { logger, last } = capture(t, { redact: { paths: ["other.iban"] } });
  const fields = {
    req: new Request("http://a.example/x", { headers: { host: "h" } }), res: new Response("x"), form: new FormData(),
    map: new Map([[{}, 1]]), set: new Set(["phone"]), headers: new Headers({ host: "h" }), query: new URLSearchParams("a=1"),
  };

  logger.info(fields, "m");
  for (const key of ["req", "res", "map", "set"]) assert.equal(last()[key], fields[key], key);
  // On Bun these have a `toJSON`, and the console gets its result.
  for (const key of ["form", "headers", "query"]) assert.deepEqual(last()[key], fields[key].toJSON?.() ?? fields[key], key);
});

test("a web object into which a path goes is always printed as a plain object", (t) => {
  const headers = () => new Headers({ host: "h" });
  const form = new FormData();

  form.append("name", "n");

  const values = [
    [headers(), { host: "h" }],
    [new Request("http://a.example/x", { headers: headers() }), { method: "GET", url: "http://a.example/x", headers: { host: "h" } }],
    [new Response(null, { status: 204, headers: headers() }), { status: 204, url: "", headers: { host: "h" } }],
    [form, { name: "n" }],
    [new URLSearchParams("a=1"), { a: "1" }],
    [new Map([["id", 1]]), { id: 1 }],
    [new Set([1, { id: 2 }]), [1, { id: 2 }]],
    [new Blob(["x"]), {}],
    [new AbortController().signal, {}],
    [new ReadableStream(), {}],
  ];

  for (const [path, wrap] of [
    ["value.iban", (value) => ({ value })],
    ["*.iban", (value) => ({ value })],
    ["*.headers.iban", (value) => ({ value })],
    ["ctx.value.iban", (value) => ({ ctx: { id: 1, value } })],
    ["*.*.iban", (value) => ({ ctx: { id: 1, value } })],
    ["list[*].iban", (value) => ({ list: [value] })],
  ]) {
    const { logger, last } = capture(t, { redact: { paths: [path] } });

    for (const [value, written] of values) {
      logger.info(wrap(value), "m");
      assert.equal(last().msg, "m");

      const { value: field, ctx, list } = last();
      const printed = list ? list[0] : ctx ? ctx.value : field;

      assert.deepEqual(printed, written, `${path} ${Object.prototype.toString.call(value)}`);
    }
  }
});

test("a path that ends at a web object and one that goes into it censor the whole object in a console", (t) => {
  const form = new FormData();

  form.append("name", "s3cret");

  const paths = [
    ["order[*][*]", "*.data"], ["order.*.*", "*.data"], ["order[*][*][*]", "*.data"], ["*.*.*", "order.data"],
    ["order.*.iban", "*.data"], ["*.*.size", "*.data"],
  ];

  for (const redact of paths.flatMap((pair) => [pair, pair.toReversed()])) {
    const { logger, last } = capture(t, { redact: { paths: redact } });

    for (const data of [
      new URLSearchParams("x=s3cret"), new Headers({ "x-key": "s3cret" }), new Map([["id", "s3cret"]]), new Set(["s3cret"]),
      new Request("http://a.example/s3cret"), new Response("s3cret"), new Blob(["s3cret"]), form,
    ]) {
      logger.info({ order: { data } }, "m");
      assert.deepEqual(
        [last().msg, last().order], ["m", { data: "[REDACTED]" }], `${redact} ${Object.prototype.toString.call(data)}`,
      );
    }
  }
});

test("a path censors the items of a Set in a console", (t) => {
  const { logger, last } = capture(t, { redact: { paths: ["order.items[*].iban"] } });
  const items = new Set([{ id: 1, iban: "s3cret" }]);

  logger.info({ order: { items } }, "m");
  assert.deepEqual(last().order, { items: [{ id: 1, iban: "[REDACTED]" }] });
  assert.deepEqual([...items], [{ id: 1, iban: "s3cret" }]);
});

test("a large collection costs a line no copy of all its entries", (t) => {
  let reads = 0;

  class Counted extends Map {
    *[Symbol.iterator]() {
      for (const entry of super[Symbol.iterator]()) {
        reads += 1;
        yield entry;
      }
    }
  }
  const map = new Counted(Array.from({ length: 5000 }, (_, id) => [`k${id}`, id]));
  const { logger, last } = capture(t);

  logger.info({ map }, "m");
  assert.equal(last().map, map);
  assert.equal(reads, 0);

  map.set("phone", "s3cret");
  logger.info({ map }, "m");
  assert.ok(reads <= 1001, String(reads));
  assert.deepEqual([last().map.k0, last().map.k999, last().map.k1000, last().map["..."]], [0, 999, undefined, "[Truncated]"]);
  assert.doesNotMatch(JSON.stringify(last()), /s3cret/);

  browser.configureLogger({ service: "web", level: "info", force: true, redact: { paths: ["*.iban"] } });
  logger.info({ set: new Set(map.values()) }, "m");
  assert.equal(last().set.length, 1001);
  assert.equal(last().set.at(-1), "[Truncated]");
});
