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
