import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { inspect } from "node:util";

import * as node from "../dist/index.js";

const importBrowser = () => import("../dist/index.browser.js");

test("browser entry exports the same names as the Node entry", async () => {
  const browser = await importBrowser();
  assert.deepEqual(Object.keys(browser), Object.keys(node));
  assert.equal(browser.default, browser.logger);
});

test("browser bundle contains no async_hooks import", async () => {
  const bundle = await readFile(new URL("../dist/index.browser.js", import.meta.url), "utf8");
  assert.doesNotMatch(bundle, /async_hooks/);
});

test("browser withLogContext passes through the callback and leaves context empty", async () => {
  const browser = await importBrowser();
  const result = Promise.resolve(42);

  assert.equal(browser.withLogContext({ traceId: "abcd1234-ef" }, () => {
    assert.deepEqual(browser.getLogContext(), {});
    assert.deepEqual(browser.traceHeaders(), {});

    return result;
  }), result);
  assert.equal(await result, 42);
});

for (const condition of ["browser", "edge-light", "worker"]) {
  test(`the ${condition} condition resolves the browser entry before import`, () => {
    const resolved = execFileSync(process.execPath, [
      "--conditions=" + condition,
      "--input-type=module",
      "--eval",
      'process.stdout.write(import.meta.resolve("@nexload-sdk/logger"))',
    ], { encoding: "utf8", cwd: new URL("..", import.meta.url) });

    assert.equal(resolved, new URL("../dist/index.browser.js", import.meta.url).href);
  });
}

test("browser logger writes redacted, serialized records without a Node process global", async (t) => {
  const write = t.mock.method(console, "error", () => {});
  const previousProcess = globalThis.process;
  globalThis.process = undefined;

  try {
    const { configureLogger, logger } = await import("../dist/index.browser.js?no-process");
    configureLogger({ service: "edge", level: "info" });
    logger.child({ module: "requests" }).error({
      err: new Error("failed"),
      token: "secret",
    }, "request failed");
  } finally {
    globalThis.process = previousProcess;
  }

  const [record] = write.mock.calls[0].arguments;
  assert.equal(record.service, "edge");
  assert.equal(record.module, "requests");
  assert.equal(record.level, "error");
  assert.equal(record.err.message, "failed");
  assert.equal(record.token, "[REDACTED]");
  assert.equal(record.msg, "request failed");
  assert.equal(new Date(record.time).toISOString(), record.time);
});

test("browser logger censors default and custom paths and keeps native values", async (t) => {
  const write = t.mock.method(console, "info", () => {});
  const state = Symbol.for("@nexload-sdk/logger/state");
  const previous = globalThis[state];
  delete globalThis[state];

  try {
    const { configureLogger, logger } = await importBrowser();
    const fields = { user: { phone: "p", iban: "i", id: 1 }, url: new URL("http://a.example/"), error: new Error("m") };

    for (const redact of [undefined, { paths: ["*.iban"] }]) {
      configureLogger({ service: "edge", level: "info", redact, force: true });
      logger.child({ customer: { token: "t" } }).info(fields, "m");

      const [record] = write.mock.calls.at(-1).arguments;
      assert.deepEqual(record.customer, { token: "[REDACTED]" });
      assert.deepEqual(record.user, { phone: "[REDACTED]", iban: redact ? "[REDACTED]" : "i", id: 1 });
      assert.equal(record.url, "http://a.example/");
      assert.equal(record.error.message, "m");
      assert.equal(record.service, "edge");
    }
    assert.equal(fields.user.phone, "p");
  } finally {
    globalThis[state] = previous;
  }
});

test("browser logger prints the result of toJSON, censored by default and custom paths", async (t) => {
  const write = t.mock.method(console, "info", () => {});
  const state = Symbol.for("@nexload-sdk/logger/state");
  const previous = globalThis[state];
  delete globalThis[state];

  class Customer {
    id = 1;
    phone = "s3cret";
    nationalCode = "s3cret";
    internal = "notInJson";
    _data = { zip: "s3cret", city: "c" };

    get address() {
      return this._data;
    }

    toJSON() {
      return { id: this.id, contact: this.phone, code: this.nationalCode, address: { home: this.address }, iban: "i" };
    }
  }
  class Request {
    _h = { authorization: "s3cret", host: "h" };

    get headers() {
      return this._h;
    }
  }

  try {
    const { configureLogger, logger } = await importBrowser();
    const value = new Customer();
    const fields = { value, req: new Request() };
    const calls = [() => logger.info(fields, "m"), () => logger.child(fields).info("m")];
    const print = (redact, call) => {
      configureLogger({ service: "edge", level: "info", redact, force: true });
      call();

      return write.mock.calls.at(-1).arguments[0];
    };
    const plain = { id: 1, contact: "[REDACTED]", address: { home: { zip: "s3cret", city: "c" } }, code: "s3cret", iban: "i" };

    for (const call of calls) {
      assert.deepEqual(print(undefined, call).value, plain);
      assert.deepEqual(print({ paths: ["*.other"] }, call).value, plain);

      for (const zip of ["*.*.zip", "value.address.zip"]) {
        const record = print({ paths: ["*.nationalCode", "*.iban", zip] }, call);
        assert.deepEqual(record.value, {
          id: 1, contact: "[REDACTED]", address: { home: { zip: "[REDACTED]", city: "c" } }, code: "[REDACTED]", iban: "[REDACTED]",
        });
        assert.deepEqual({ ...record.req }, { _h: { authorization: "[REDACTED]", host: "h" } });
        assert.doesNotMatch(inspect(record, { depth: 9, showHidden: true, getters: true }), /s3cret|notInJson/);
      }
    }
    assert.equal(value._data.zip, "s3cret");
  } finally {
    globalThis[state] = previous;
  }
});

/** Gives a function that logs one record with a configuration and returns what the console got. */
async function browserPrinter(t) {
  const write = t.mock.method(console, "info", () => {});
  const state = Symbol.for("@nexload-sdk/logger/state");
  const previous = globalThis[state];
  const { configureLogger, logger } = await importBrowser();

  delete globalThis[state];
  t.after(() => { globalThis[state] = previous; });

  return (redact, call) => {
    configureLogger({ service: "edge", level: "info", redact, force: true });
    call(logger);

    return write.mock.calls.at(-1).arguments[0];
  };
}

test("browser logger gives native objects to the console as they are", async (t) => {
  const print = await browserPrinter(t);

  class Session {
    #id = 1;
    name = "n";
    get id() {
      return this.#id;
    }
  }
  const fields = {
    map: new Map([["a", 1]]), set: new Set([1]), headers: new Headers({ a: "b" }), event: new Event("click"), session: new Session(),
  };

  for (const call of [(log) => log.info(fields, "m"), (log) => log.child(fields).info("m")]) {
    const record = print(undefined, call);

    for (const [key, value] of Object.entries(fields)) {
      // On Bun `Headers` has a `toJSON`, and the console gets its result.
      if (typeof value.toJSON === "function") assert.deepEqual(record[key], value.toJSON());
      else assert.equal(record[key], value, key);
    }
  }
  // Pino clones each value for a wildcard path, but the call must not fail.
  assert.equal(print({ paths: ["*.iban"] }, (log) => log.info(fields, "m")).session.name, "n");
  assert.equal(print({ paths: ["user.iban"] }, (log) => log.info(fields, "m")).map, fields.map);
  assert.equal(print({ paths: ["user.iban"] }, (log) => log.info(fields, "m")).event, fields.event);
});

test("browser logger prints censored copies of what a request keeps behind a getter", async (t) => {
  const print = await browserPrinter(t);
  const headers = { authorization: "s3cret", host: "h" };

  class Raw {
    #headers = headers;
    get headers() {
      return this.#headers;
    }
  }
  class Request {
    raw = new Raw();
    get headers() {
      return this.raw.headers;
    }
    toJSON() {
      return { request: { headers: this.raw.headers }, again: [new Map([["h", this.raw.headers]]), new Set([this.raw.headers])] };
    }
  }
  class Listed {
    all = new Map([["h", headers]]);
    get headers() {
      return this.all.get("h");
    }
  }
  for (const [redact, host] of [[undefined, "h"], [{ paths: ["req.headers.host"] }, "[REDACTED]"]]) {
    const censored = { authorization: "[REDACTED]", host };

    for (const wrap of [(req) => (log) => log.info({ req }, "m"), (req) => (log) => log.child({ req }).info("m")]) {
      assert.deepEqual(print(redact, wrap(new Request())).req, {
        request: { headers: censored }, again: [new Map([["h", censored]]), new Set([censored])],
      });
      assert.deepEqual(print(redact, wrap(new Listed())).req, { all: new Map([["h", censored]]) });
      assert.deepEqual(headers, { authorization: "s3cret", host: "h" });
    }
  }

  // A copy cannot stand for an instance with private fields, so the console gets its JSON form.
  class Holder {
    #headers = headers;
    toJSON() {
      return { h: this.#headers };
    }
  }
  class Broken {
    toJSON() {
      throw new Error("no");
    }
  }
  class Itself {
    id = 1;
    toJSON() {
      return this;
    }
  }
  const mixed = new class extends Request {
    toJSON() {
      const url = new URL("http://a.example/x");

      return { holder: new Holder(), broken: new Broken(), itself: new Itself(), url, get bad() { throw new Error("no"); } };
    }
  }();
  const { holder, broken, itself, url, bad } = print(undefined, (log) => log.info({ req: mixed }, "m")).req;

  assert.deepEqual(holder, { h: { authorization: "[REDACTED]", host: "h" } });
  assert.deepEqual([broken, bad, itself.id], ["[unable to serialize]", "[unable to serialize]", 1]);
  assert.equal(String(url), "http://a.example/x");

  // Behind the limits of the copy the console gets a mark, not the clear object.
  const deep = Array.from({ length: 20 }).reduce((child) => ({ child }), headers);
  const wide = [...Array.from({ length: 5000 }, () => 0), headers];

  for (const result of [deep, wide]) {
    const req = new class extends Request {
      toJSON() {
        return { id: 1, result };
      }
    }();
    const record = print(undefined, (log) => log.info({ req }, "m"));

    assert.equal(record.req.id, 1);
    assert.doesNotMatch(inspect(record, { depth: 99, maxArrayLength: null }), /s3cret/);
    assert.match(inspect(record, { depth: 99 }), /\[Truncated\]/);
  }
});
