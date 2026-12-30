import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";

import * as browser from "../dist/index.browser.js";
import { createTestLogger } from "../dist/testing.js";
import { importCopy } from "./copies.mjs";
import { payloadPino } from "./siblings.mjs";

const CENSORED = "[REDACTED]";
const SECRET = "s3cret";
const KEYS = ["password", "token", "secret", "apiKey", "authorization", "cookie", "otp", "phone", "mobile", "merchant"];

const sdk = await importCopy("redaction");

/** Each logger that an application can hold, with the entry and the raw text of its last line. */
const loggers = {
  "SDK logger"(redact, base) {
    const lines = [];
    sdk.configureLogger({ service: "test", redact, base, destination: { write: (line) => lines.push(line) }, force: true });

    return { log: sdk.logger, withLogContext: sdk.withLogContext, last: () => lines.at(-1) };
  },
  "test logger"(redact, base) {
    const { logger, entries } = createTestLogger({ redact, base });

    return { log: logger, raw: true, last: () => JSON.stringify(entries.at(-1)) };
  },
  "Payload's pino"(redact, base) {
    const lines = [];
    sdk.configureLogger({ service: "test", redact, base, destination: { write() {} }, force: true });
    const { options } = sdk.getPayloadLoggerConfig();
    const log = payloadPino()(options, { write: (line) => lines.push(line) });

    return { log, raw: true, withLogContext: sdk.withLogContext, last: () => lines.at(-1) };
  },
  "Payload's pino in a worker"(redact, base) {
    const lines = [];
    browser.configureLogger({ service: "test", redact, base, force: true });
    const { options } = browser.getPayloadLoggerConfig();
    const log = payloadPino()(options, { write: (line) => lines.push(line) });

    return { log, raw: true, last: () => lines.at(-1) };
  },
  "browser logger"(redact, base) {
    const records = [];
    const { info } = console;

    // Pino takes the methods of the console when it creates a logger.
    console.info = (fields) => { records.push(fields); };
    try {
      browser.configureLogger({ service: "test", redact, base, force: true });
    } finally {
      console.info = info;
    }

    // A console also reads the record after the call.
    return { log: browser.logger, last: () => JSON.stringify(records.at(-1)), lastRecord: () => records.at(-1) };
  },
};

function record(value) {
  return {
    ...Object.fromEntries(KEYS.map((key) => [key, value])),
    user: { id: 1, ...Object.fromEntries(KEYS.map((key) => [key, value])), profile: { phone: "kept" } },
    body: { a: value },
    req: { method: "GET", body: value, token: value, headers: { authorization: value, cookie: value, token: "kept" } },
    headers: { authorization: value, cookie: value, host: "h" },
    order: { body: "kept" },
  };
}

const expected = record(CENSORED);
expected.body = CENSORED;

for (const [name, create] of Object.entries(loggers)) {
  const setup = (redact, base) => {
    const { log, last, lastRecord = () => JSON.parse(last()), ...rest } = create(redact, base);
    const lineOf = (call) => {
      call(log);

      return last();
    };

    const recordOf = (call) => {
      call(log);

      return lastRecord();
    };

    return { log, lineOf, recordOf, entryOf: (call) => JSON.parse(lineOf(call)), ...rest };
  };
  const pick = (entry, keys = Object.keys(expected)) => Object.fromEntries(keys.map((key) => [key, entry[key]]));

  test(`${name}: default keys are censored in fields, two levels deep`, () => {
    const { lineOf } = setup();
    const line = lineOf((log) => log.info(record(SECRET), "m"));

    assert.deepEqual(pick(JSON.parse(line)), expected);
    assert.doesNotMatch(line, /s3cret/);
  });

  test(`${name}: default keys are censored in bindings`, () => {
    const { lineOf, raw, withLogContext } = setup();
    const calls = [
      (log) => log.child(record(SECRET)).info("m"),
      (log) => log.child({ module: "a" }).child(record(SECRET)).info("m"),
      (log) => log.child(record(SECRET)).child({ module: "a" }).info("m"),
      ...raw
        ? [(log) => {
          const child = log.child({ module: "a" });
          child.setBindings(record(SECRET));
          child.info("m");
        }, (log) => {
          const child = log.child({ module: "a" }, { level: "info" }).child({});
          child.setBindings({ first: 1 });
          child.setBindings(record(SECRET));
          child.info("m");
        }]
        : [],
      ...withLogContext ? [(log) => withLogContext(record(SECRET), () => log.info({ a: 1 }, "m"))] : [],
    ];

    for (const call of calls) {
      const line = lineOf(call);
      assert.deepEqual(pick(JSON.parse(line)), expected);
      assert.doesNotMatch(line, /s3cret/);
    }
  });

  test(`${name}: base fields are censored and bindings keep their form`, () => {
    const { lineOf } = setup(undefined, { phone: SECRET, region: "eu" });
    const line = lineOf((log) => log.child({ note: "a \"quoted\"\ntext", token: SECRET, none: undefined, zero: 0 }).info("m"));

    assert.doesNotMatch(line, /s3cret/);
    assert.deepEqual(pick(JSON.parse(line), ["phone", "region", "note", "token", "zero", "msg"]), {
      phone: CENSORED, region: "eu", note: "a \"quoted\"\ntext", token: CENSORED, zero: 0, msg: "m",
    });
  });

  test(`${name}: null is censored, undefined is not written`, () => {
    const { entryOf } = setup();
    const entry = entryOf((log) => log.info({ token: null, otp: undefined, user: { phone: null, mobile: undefined } }));

    assert.equal(entry.token, CENSORED);
    assert.equal("otp" in entry, false);
    assert.deepEqual(entry.user, { phone: CENSORED });
  });

  test(`${name}: class instances, frozen input and the caller's object`, () => {
    class Person {
      id = 1;
      phone = SECRET;
    }
    const { entryOf } = setup();
    const frozen = Object.freeze({ token: SECRET, user: Object.freeze({ phone: SECRET, id: 1 }) });
    const input = record(SECRET);
    const before = structuredClone(input);

    assert.deepEqual(entryOf((log) => log.info({ person: new Person() })).person, { id: 1, phone: CENSORED });
    assert.deepEqual(pick(entryOf((log) => log.info(frozen)), ["token", "user"]), {
      token: CENSORED, user: { phone: CENSORED, id: 1 },
    });
    entryOf((log) => log.info(input));
    entryOf((log) => log.child(input).info("m"));
    assert.deepEqual(input, before);
  });

  test(`${name}: a class with toJSON cannot rename a censored value`, () => {
    class Contact {
      phone = SECRET;
      toJSON() {
        return { contact: this.phone };
      }
    }
    const { lineOf } = setup();

    // The line comes first: a logger that Payload built is protected from its first line on.
    for (const call of [
      (target) => target.info({ value: new Contact() }),
      (target) => target.child({ value: new Contact() }).info("m"),
      (target) => target.child({ a: 1 }).child({ value: new Contact() }).info("m"),
    ]) assert.deepEqual(JSON.parse(lineOf(call)).value, { contact: CENSORED });
  });

  test(`${name}: toJSON of a request cannot rename or move a header`, () => {
    const { lineOf } = setup();
    const request = (toJSON) => ({ req: { method: "GET", body: SECRET, headers: { authorization: SECRET, cookie: SECRET, host: "h" }, toJSON } });
    const plain = { authorization: CENSORED, cookie: CENSORED, host: "h" };

    for (const [toJSON, written] of [
      [function () { return { h: this.headers }; }, { h: plain }],
      [function () { return { auth: this.headers.authorization, host: this.headers.host }; }, { auth: CENSORED, host: "h" }],
      [function () { return { all: { ...this, toJSON: undefined } }; }, { all: { method: "GET", body: CENSORED, headers: plain } }],
    ]) {
      const fields = request(toJSON);

      for (const call of [(log) => log.info(fields), (log) => log.child(fields).info("m")]) {
        const line = lineOf(call);
        assert.doesNotMatch(line, /s3cret/);
        assert.deepEqual(JSON.parse(line).req, written);
      }
      assert.equal(fields.req.headers.authorization, SECRET);
    }

    class LazyRequest {
      state = { authorization: SECRET, host: "h" };
      get headers() {
        return this.state;
      }
      toJSON() {
        return { h: this.headers };
      }
    }
    const lazy = new LazyRequest();

    assert.deepEqual(JSON.parse(lineOf((log) => log.info({ req: lazy }))).req, { h: { authorization: CENSORED, host: "h" } });
    assert.equal(lazy.state.authorization, SECRET);
  });

  test(`${name}: custom paths censor what toJSON reads and what it returns`, () => {
    class Headers {
      constructor() {
        Object.assign(this, { "x-key": SECRET, host: "h" });
      }
      toJSON() {
        return { k: this["x-key"], host: this.host };
      }
    }
    class Customer {
      name = "n";
      code = SECRET;
      address = { zip: SECRET, city: "c" };
      get nationalCode() {
        return this.code;
      }
      toJSON() {
        return { name: this.name, nationalCode: this.nationalCode, place: this.address, home: { zip: SECRET, city: "c" } };
      }
    }
    const paths = ["req.headers.x-key", "*.nationalCode", "*.address.zip", "*.home.zip"];
    const { lineOf } = setup({ paths });
    const customer = new Customer();
    const fields = { req: { headers: new Headers() }, customer };

    for (const call of [(log) => log.info(fields), (log) => log.child(fields).info("m")]) {
      const { req, customer: written } = JSON.parse(lineOf(call));
      assert.deepEqual(req, { headers: { k: CENSORED, host: "h" } });
      assert.equal(written.name, "n");
      assert.deepEqual(written.place, { zip: CENSORED, city: "c" });
    }
    assert.equal(customer.address.zip, SECRET);

    // Only values of the result match here. The class also has a getter with the name of one of them.
    const returned = setup({ paths: ["*.nationalCode", "*.home.zip"] });

    for (const call of [(log) => log.info({ customer }), (log) => log.child({ customer }).info("m")]) {
      const written = JSON.parse(returned.lineOf(call)).customer;
      assert.equal(written.nationalCode, CENSORED);
      assert.equal(written.name, "n");
    }
    class Order {
      id = 1;
      toJSON() {
        return { id: this.id, nationalCode: SECRET, home: { zip: SECRET, city: "c" } };
      }
    }
    assert.deepEqual(JSON.parse(returned.lineOf((log) => log.info({ order: new Order() }))).order, {
      id: 1, nationalCode: CENSORED, home: { zip: CENSORED, city: "c" },
    });
  });

  test(`${name}: headers behind a getter are censored where the request keeps them`, () => {
    class Request {
      constructor(key) {
        this.method = "GET";
        this[key] = { authorization: SECRET, host: "h" };
      }
    }
    class Shallow extends Request {
      constructor() {
        super("_h");
      }
      get headers() {
        return this._h;
      }
    }
    class Renaming extends Shallow {
      toJSON() {
        return { h: this._h, same: this.headers === this._h };
      }
    }
    class Deep {
      method = "GET";
      state = { list: [{ authorization: SECRET, host: "h" }], self: undefined };
      constructor() {
        this.state.self = this.state;
      }
      get headers() {
        return this.state.list[0];
      }
      toJSON() {
        return { h: this.state.self.list[0] };
      }
    }
    class Unusual extends Shallow {
      get headers() {
        return this[Symbol.for("test.headers")] ??= this._h;
      }
      toJSON() {
        return { h: this[Symbol.for("test.headers")] };
      }
    }
    const { lineOf, raw } = setup();
    const headers = { authorization: CENSORED, host: "h" };

    for (const [req, written] of [
      [new Shallow(), { method: "GET", _h: headers }],
      [Object.freeze(new Shallow()), { method: "GET", _h: headers }],
      [new Renaming(), { h: headers, same: true }],
      [new Deep(), { h: headers }],
      [new Unusual(), { h: headers }],
    ]) {
      const before = req._h ?? req.state.list[0];

      for (const call of [(log) => log.info({ req }), (log) => log.child({ req }).info("m")]) {
        assert.deepEqual(JSON.parse(lineOf(call)).req, written);
      }
      if (raw) {
        assert.equal(JSON.parse(lineOf((log) => log.info("%j", { req }))).msg, JSON.stringify({ req: written }));
      }
      assert.equal(before.authorization, SECRET);
    }
  });

  test(`${name}: a custom path through a getter with the name of a returned key`, () => {
    class Aliased {
      _data = { zip: SECRET, city: "c" };
      get address() {
        return this._data;
      }
      toJSON() {
        return { address: { home: this.address } };
      }
    }
    class Reshaped {
      profile = { zip: SECRET, name: "n" };
      get address() {
        return this.profile;
      }
      toJSON() {
        return { address: { zip: this.address.zip, label: this.address.name }, text: `c ${this.address.name}` };
      }
    }
    class Direct {
      _data = { zip: SECRET, city: "c" };
      get address() {
        return this._data;
      }
      toJSON() {
        return { zip: this._data.zip, city: this._data.city };
      }
    }
    class Hidden {
      id = 1;
      constructor() {
        Object.defineProperty(this, "_data", { value: { zip: SECRET, city: "c" } });
      }
      get address() {
        return this._data;
      }
      toJSON() {
        return { home: this.address, keys: Object.keys(this) };
      }
    }
    const home = { zip: CENSORED, city: "c" };

    for (const [path, Value, written] of [
      ["*.*.zip", Aliased, { address: { home } }],
      ["*.address.zip", Aliased, { address: { home } }],
      ["value.address.zip", Aliased, { address: { home } }],
      ["*.address.zip", Reshaped, { address: { zip: CENSORED, label: "n" }, text: "c n" }],
      ["*.*.zip", Reshaped, { address: { zip: CENSORED, label: "n" }, text: "c n" }],
      ["*.address.zip", Direct, { zip: CENSORED, city: "c" }],
      ["*.address.zip", Hidden, { home, keys: ["id"] }],
    ]) {
      const { lineOf } = setup({ paths: [path] });
      const value = new Value();

      for (const call of [(log) => log.info({ value }), (log) => log.child({ value }).info("m")]) {
        assert.deepEqual(JSON.parse(lineOf(call)).value, written, path);
      }
      assert.equal((value._data ?? value.profile).zip, SECRET);
    }
  });

  test(`${name}: a custom path through a getter of a class without toJSON`, () => {
    class Customer {
      phone = SECRET;
      _data = { zip: SECRET, city: "c" };
      get address() {
        return this._data;
      }
    }
    const { lineOf } = setup({ paths: ["*.address.zip"] });
    const customer = new Customer();

    for (const call of [(log) => log.info({ customer }), (log) => log.child({ customer }).info("m")]) {
      assert.deepEqual(JSON.parse(lineOf(call)).customer, { phone: CENSORED, _data: { zip: CENSORED, city: "c" } });
    }
    assert.equal(customer._data.zip, SECRET);
  });

  test(`${name}: a default and a custom path through the same getter`, () => {
    class Request {
      _h = { cookie: SECRET, "x-key": SECRET, host: "h" };
      get headers() {
        return this._h;
      }
    }
    class Fresh extends Request {
      #count = 1;
      get headers() {
        return { ...this._h, count: this.#count };
      }
    }
    const { lineOf } = setup({ paths: ["req.headers.x-key"] });

    for (const call of [(log) => log.info({ req: new Request() }), (log) => log.child({ req: new Request() }).info("m")]) {
      assert.deepEqual(JSON.parse(lineOf(call)).req, { _h: { cookie: CENSORED, "x-key": CENSORED, host: "h" } });
    }
    assert.equal(JSON.parse(lineOf((log) => log.info({ req: new Fresh() }))).req._h.host, "h");
  });

  test(`${name}: exact and wildcard custom paths leave the caller's object alone`, () => {
    class Order {
      constructor(address) {
        this.address = address;
      }
      toJSON() {
        return { place: this.address };
      }
    }
    const { lineOf } = setup({ paths: ["value.*.zip", "value.place.city", "*.place.*"] });

    for (const address of [{ zip: SECRET, city: "c" }, Object.freeze({ zip: SECRET, city: "c" })]) {
      const written = JSON.parse(lineOf((log) => log.info({ value: new Order(address) }))).value;
      assert.deepEqual(written, { place: { zip: CENSORED, city: CENSORED } });
      assert.deepEqual(address, { zip: SECRET, city: "c" });
    }

    class Inner {
      _data = { zip: SECRET };
      get address() {
        return this._data;
      }
    }
    const inner = new Inner();
    const through = setup({ paths: ["value.address.*"] });

    through.lineOf((log) => log.info({ value: { inner, toJSON() { return this.inner; } } }));
    through.lineOf((log) => log.info({ value: { toJSON: () => inner } }));
    assert.equal(inner._data.zip, SECRET);
  });

  /** Ways to keep an object that only a getter and `toJSON` can reach. */
  const stores = {
    "a private field": (value) => {
      class Raw {
        #value = value;
        get() {
          return this.#value;
        }
      }
      const raw = new Raw();

      return () => raw.get();
    },
    "a Map": (value) => {
      const map = new Map([["value", value]]);

      return () => map.get("value");
    },
    "a closure": (value) => () => value,
  };

  const frozen = Object.freeze({ authorization: SECRET, host: "h" });

  /** A request whose `toJSON` does not read `headers` through the getter. */
  class WrappedRequest {
    constructor(read) {
      this.read = read;
    }
    get headers() {
      return this.read();
    }
    toJSON() {
      const { authorization, host } = this.read();

      return { request: { headers: this.read() }, text: `${authorization} ${host}` };
    }
  }

  for (const [store, keep] of Object.entries(stores)) {
    test(`${name}: headers that a request keeps in ${store} are censored`, () => {
      for (const [redact, host] of [
        [undefined, "h"], [{ paths: ["*.iban"] }, "h"], [{ paths: ["req.headers.host"] }, CENSORED], [{ paths: ["*.headers.host"] }, CENSORED],
      ]) {
        const { lineOf, raw } = setup(redact);
        const headers = { authorization: SECRET, host: "h" };
        const req = new WrappedRequest(keep(headers));
        const written = { request: { headers: { authorization: CENSORED, host } }, text: `${CENSORED} ${host}` };

        for (const call of [(log) => log.info({ req }), (log) => log.child({ req }).info("m")]) {
          assert.deepEqual(JSON.parse(lineOf(call)).req, written);
        }
        if (raw) {
          assert.equal(JSON.parse(lineOf((log) => log.info("%j", { req }))).msg, JSON.stringify({ req: written }));
        }
        assert.deepEqual(headers, { authorization: SECRET, host: "h" });
      }
    });
  }

  test(`${name}: values behind a getter are back in their place after each line`, () => {
    class Failing extends WrappedRequest {
      toJSON() {
        throw new Error("no");
      }
    }
    class Writing extends WrappedRequest {
      toJSON() {
        this.read().authorization = "new";

        return { headers: this.read() };
      }
    }
    class Customer {
      constructor() {
        const address = { zip: SECRET, city: "c" };
        this.read = () => address;
      }
      get address() {
        return this.read();
      }
      toJSON() {
        return { place: this.read(), address: this.read() };
      }
    }
    const { lineOf } = setup({ paths: ["*.address.zip"] });
    const headers = { authorization: SECRET, host: "h" };
    const customer = new Customer();

    assert.equal(JSON.parse(lineOf((log) => log.info({ req: new Failing(() => headers) }))).req, "[unable to serialize]");
    assert.deepEqual(headers, { authorization: SECRET, host: "h" });

    lineOf((log) => log.info({ req: new Writing(() => headers) }));
    assert.deepEqual(headers, { authorization: "new", host: "h" });

    for (const call of [(log) => log.info({ customer }), (log) => log.child({ customer }).info("m")]) {
      const address = { zip: CENSORED, city: "c" };
      assert.deepEqual(JSON.parse(lineOf(call)).customer, { place: address, address });
      assert.deepEqual(customer.read(), { zip: SECRET, city: "c" });
    }
  });

  test(`${name}: frozen and fresh values behind a getter are censored`, () => {
    class Kept {
      constructor(headers) {
        this.state = Object.freeze({ headers: Object.freeze(headers) });
      }
      get headers() {
        return this.state.headers;
      }
      toJSON() {
        return { h: this.state.headers };
      }
    }
    class Fresh {
      #count = 0;
      key = SECRET;
      get headers() {
        return { authorization: SECRET, host: "h", count: ++this.#count > 0, key: this.key };
      }
      toJSON() {
        return { h: this.headers };
      }
    }
    for (const [redact, host] of [[undefined, "h"], [{ paths: ["req.headers.host"] }, CENSORED]]) {
      const { lineOf } = setup(redact);
      const reqOf = (req) => JSON.parse(lineOf((log) => log.info({ req }))).req;

      assert.deepEqual(reqOf(new Kept({ authorization: SECRET, host: "h" })), { h: { authorization: CENSORED, host } });
      assert.deepEqual(reqOf(new Fresh()), { h: { authorization: CENSORED, host, count: true, key: SECRET } });

      // Nothing can censor a frozen object that only the instance can reach.
      assert.equal(reqOf(new WrappedRequest(() => frozen)), "[unable to serialize]");
    }
  });

  test(`${name}: a frozen object that the request also keeps in a Map is censored in both places`, () => {
    class Request {
      _h = Object.freeze({ authorization: SECRET, host: "h" });
      all = new Map([["h", this._h]]);
      get headers() {
        return this._h;
      }
      toJSON() {
        return { own: this._h, listed: { h: this.all.get("h") } };
      }
    }
    class Itself extends Request {
      toJSON() {
        return this.all.get("h");
      }
    }
    for (const [redact, host] of [[undefined, "h"], [{ paths: ["req.headers.host"] }, CENSORED]]) {
      const { lineOf } = setup(redact);
      const h = { authorization: CENSORED, host };

      for (const wrap of [(req) => (log) => log.info({ req }), (req) => (log) => log.child({ req }).info("m")]) {
        assert.deepEqual(JSON.parse(lineOf(wrap(new Request()))).req, { own: h, listed: { h } });
        assert.deepEqual(JSON.parse(lineOf(wrap(new Itself()))).req, h);
      }
    }
  });

  test(`${name}: headers of a tagged class, also inside an error, are censored`, () => {
    class Headers {
      authorization = SECRET;
      host = "HOST";
      get [Symbol.toStringTag]() {
        return "ClientHeaders";
      }
    }
    class HeadersWithToJSON extends Headers {
      toJSON() {
        return { ...this };
      }
    }
    class Request {
      constructor(headers) {
        this.config = { url: "/u", headers };
      }
      get headers() {
        return this.config.headers;
      }
    }
    class WithToJSON extends Request {
      toJSON() {
        return { config: this.config };
      }
    }
    class WithError extends Request {
      toJSON() {
        return { error: Object.assign(new Error("x"), { config: this.config }) };
      }
    }
    class HoldsError extends Request {
      error = Object.assign(new Error("x"), { config: this.config });
    }
    class HoldsGetter extends Request {
      toJSON() {
        const { headers } = this;

        return { get headers() { return headers; }, get text() { return headers.authorization; } };
      }
    }
    for (const redact of [undefined, { paths: ["req.headers.host"] }]) {
      const { recordOf } = setup(redact);

      for (const Type of [Request, WithToJSON, WithError, HoldsError, HoldsGetter]) {
        for (const headers of [new Headers(), new HeadersWithToJSON()]) {
          const req = new Type(headers);

          for (const call of [(log) => log.info({ req }), (log) => log.child({ req }).info("m")]) {
            // A console shows more than JSON.
            const shown = inspect(recordOf(call), { depth: 12, getters: true });

            assert.doesNotMatch(shown, /s3cret/, Type.name);
            assert.match(shown, /\[REDACTED\]/, Type.name);
            if (redact) assert.doesNotMatch(shown, /HOST/, Type.name);
          }
          assert.deepEqual([headers.authorization, headers.host], [SECRET, "HOST"]);
        }
      }
    }
  });

  test(`${name}: native values with getters do not break a path of two wildcards`, () => {
    const { entryOf } = setup({ paths: ["*.*.iban"] });
    const { signal } = new AbortController();
    const values = {
      response: new Response("x", { headers: { "content-type": "text/plain" } }),
      request: new Request("http://a.example/x"), query: new URLSearchParams("a=1"),
      signal, event: new Event("x"), blob: new Blob(["x"]),
    };

    // A console prints the content of these, so the browser build gives it in the place of the object.
    const contents = {
      response: { status: 200, url: "", headers: { "content-type": "text/plain" } },
      request: { method: "GET", url: "http://a.example/x", headers: {} },
      query: { a: "1" },
    };
    const isBrowserBuild = name === "browser logger" || name === "Payload's pino in a worker";

    for (const [key, value] of Object.entries(values)) {
      // Bun gives some of them a `toJSON`.
      const expectedValue = (isBrowserBuild && contents[key]) || JSON.parse(JSON.stringify(value));

      for (const call of [(log) => log.info({ [key]: value, a: { b: { iban: SECRET } } }), (log) => log.child({ [key]: value, a: { b: { iban: SECRET } } }).info("m")]) {
        const entry = entryOf(call);

        assert.deepEqual(entry[key], expectedValue, key);
        assert.deepEqual(entry.a, { b: { iban: CENSORED } });
      }
    }
  });

  test(`${name}: a value is not searched for what its toJSON does not return`, () => {
    let visits = 0;
    const context = new Proxy({ a: { b: 1 } }, {
      ownKeys(target) {
        visits++;

        return Reflect.ownKeys(target);
      },
    });
    class Request {
      id = 1;
      app = { context };
      _h = { authorization: SECRET, host: "h" };
      get headers() {
        return this._h;
      }
      toJSON() {
        return { id: this.id, host: this.headers.host, auth: this.headers.authorization };
      }
    }
    for (const [redact, host] of [
      [undefined, "h"], [{ paths: ["*.iban"] }, "h"], [{ paths: ["req.headers.host"] }, CENSORED],
    ]) {
      const { lineOf } = setup(redact);

      for (const call of [(log) => log.info({ req: new Request() }), (log) => log.child({ req: new Request() }).info("m")]) {
        assert.deepEqual(JSON.parse(lineOf(call)).req, { id: 1, host, auth: CENSORED });
      }
    }
    assert.equal(visits, 0);
  });

  test(`${name}: a custom path keeps a result of toJSON that is very deep or wide`, () => {
    const { recordOf } = setup({ paths: ["*.iban"] });
    let list = { id: 0 };

    for (let id = 1; id < 20_000; id++) list = { id, next: list };

    const deep = recordOf((log) => log.info({ value: { toJSON: () => ({ iban: SECRET, list }) } })).value;
    assert.equal(deep.iban, CENSORED);
    assert.equal(deep.list.next.id, 19_998);

    const wide = Object.fromEntries(Array.from({ length: 5000 }, (_, id) => [`k${id}`, id]));
    const { value } = recordOf((log) => log.info({ value: { toJSON: () => ({ iban: SECRET, wide }) } }));
    assert.deepEqual(value, { iban: CENSORED, wide });
  });

  test(`${name}: a value with private fields keeps its form when no custom path matches`, () => {
    class Money {
      currency = { code: "EUR" };
      #amount = 5;
      toJSON() {
        return { amount: this.#amount, code: this.currency.code };
      }
    }
    const { entryOf } = setup({ paths: ["*.*.iban"] });

    assert.deepEqual(entryOf((log) => log.info({ value: new Money() })).value, { amount: 5, code: "EUR" });
  });

  test(`${name}: native values stay whole next to a custom path that looks into every value`, () => {
    class Visit {
      url = new URL("http://a.example/x");
      bytes = Buffer.from("ab");
      tags = new Map([["a", { zip: SECRET }]]);
      at = new Date(0);
      get address() {
        return this.tags.get("a");
      }
      toJSON() {
        return { host: this.url.host, size: this.bytes.length, zip: this.tags.get("a").zip, at: this.at.getTime() };
      }
    }
    class Plain {
      url = new URL("http://a.example/x");
      get host() {
        return this.url.host;
      }
    }
    const { entryOf } = setup({ paths: ["*.*.*.iban", "*.address.zip", "*.code"] });

    assert.deepEqual(entryOf((log) => log.info({ visit: new Visit() })).visit, { host: "a.example", size: 2, zip: CENSORED, at: 0 });
    assert.deepEqual(setup({ paths: ["*.url"] }).entryOf((log) => log.info({ plain: new Plain() })).plain, { url: CENSORED });
  });

  test(`${name}: a toJSON that writes another line does not change the paths of the first`, () => {
    class Customer {
      nationalCode = SECRET;
      toJSON() {
        other.logger.info({ value: { toJSON: () => ({ a: 1 }) } });

        return { code: this.nationalCode };
      }
    }
    const other = createTestLogger();
    const { entryOf } = setup({ paths: ["*.nationalCode"] });
    const entry = entryOf((log) => log.info({ first: new Customer(), second: new Customer() }));

    assert.deepEqual([entry.first, entry.second], [{ code: CENSORED }, { code: CENSORED }]);
    assert.deepEqual(other.entries[0].value, { a: 1 });
  });

  test(`${name}: an error in bindings is written like err`, () => {
    const { entryOf, log } = setup();
    const error = Object.assign(new Error("m"), { params: [SECRET], code: "23505" });

    log.info("first line");
    for (const key of ["error", "err"]) {
      const written = entryOf((target) => target.child({ [key]: error }).info("m"))[key];
      assert.equal(written.message, "m");
      assert.equal(written.code, "23505");
      assert.equal("params" in written, false);
    }
  });

  test(`${name}: a custom path reaches a value with toJSON that is deeper in the field`, () => {
    /** The shape of a model of an ORM: the data is in an inner object, and the class has accessors for it. */
    class Doc {
      constructor(values) {
        this._doc = values;
      }
      get phone() {
        return this._doc.phone;
      }
      set phone(value) {
        this._doc.phone = value;
      }
      toJSON() {
        return { ...this._doc };
      }
    }
    class PrivateDoc {
      #values;
      constructor(values) {
        this.#values = values;
      }
      toJSON() {
        return { ...this.#values };
      }
    }
    class Renaming {
      constructor({ id, phone }) {
        Object.assign(this, { id, phone });
      }
      toJSON() {
        return { id: this.id, contact: this.phone, phone: this.phone };
      }
    }
    class Order {
      id = 1;
      constructor(customer) {
        this.customer = customer;
      }
    }
    for (const [Type, result] of [
      [Doc, { id: 7, phone: CENSORED }], [PrivateDoc, { id: 7, phone: CENSORED }], [Renaming, { id: 7, contact: CENSORED, phone: CENSORED }],
    ]) {
      const make = () => new Type({ id: 7, phone: SECRET });

      for (const [paths, value, written] of [
        [["value[*].phone"], [make(), { id: 7, phone: SECRET }, null, 1], [result, { id: 7, phone: CENSORED }, null, 1]],
        [["value[1].phone"], [1, make()], [1, result]],
        [["*[*].phone"], [make()], [result]],
        [["value.customer.phone"], { id: 1, customer: make() }, { id: 1, customer: result }],
        [["[\"value\"][\"customer\"].phone"], { id: 1, customer: make() }, { id: 1, customer: result }],
        [["value.*.phone"], { id: 1, customer: make() }, { id: 1, customer: result }],
        [["*.*.phone"], { id: 1, customer: make() }, { id: 1, customer: result }],
        [["*.customer.phone", "value.customer.name"], { id: 1, customer: make() }, { id: 1, customer: result }],
        [["value.customer.phone"], new Order(make()), { id: 1, customer: result }],
        [["value.customer.phone"], Object.freeze({ customer: Object.freeze(make()) }), { customer: result }],
        [["value.customer.phone"], new Doc({ customer: make() }), { customer: result }],
        [["value.customer.phone"], { toJSON: () => ({ customer: make() }) }, { customer: result }],
        [["value.list[*].customer.phone"], { list: [{ customer: make() }] }, { list: [{ customer: result }] }],
        [["value[*][*].phone"], [[make()], [make()]], [[result], [result]]],
        [["value[*].customer.phone"], [new Doc({ customer: make() })], [{ customer: result }]],
      ]) {
        const { lineOf, raw } = setup({ paths });
        const before = JSON.stringify(value);

        for (const call of [(log) => log.info({ value }), (log) => log.child({ value }).info("m")]) {
          assert.deepEqual(JSON.parse(lineOf(call)).value, written, `${Type.name} ${paths[0]}`);
        }
        if (raw) assert.equal(JSON.parse(lineOf((log) => log.info("%j", { value }))).msg, JSON.stringify({ value: written }));
        assert.equal(JSON.stringify(value), before);
      }
    }
  });

  test(`${name}: a custom path goes through a getter of a class that extends a web object`, () => {
    const address = { zip: SECRET, city: "c" };
    class Query extends URLSearchParams {
      get address() {
        return address;
      }
      toJSON() {
        return { home: this.address, page: this.get("page") };
      }
    }
    const { entryOf } = setup({ paths: ["*.address.zip", "value[*].address.zip"] });
    const written = { home: { zip: CENSORED, city: "c" }, page: "1" };

    assert.deepEqual(entryOf((log) => log.info({ value: new Query("page=1") })).value, written);
    assert.deepEqual(entryOf((log) => log.info({ value: [new Query("page=1")] })).value, [written]);
    assert.equal(address.zip, SECRET);
  });

  test(`${name}: a deeper value with toJSON that no custom path reaches is written as before`, () => {
    let calls = 0;
    const counted = { toJSON: () => ({ call: ++calls }) };
    const failing = { toJSON() { throw new Error("no"); } };
    const { entryOf } = setup({ paths: ["value.customer.phone", "value.lines[*].code"] });

    assert.deepEqual(entryOf((log) => log.info({ value: { other: counted, lines: [] } })).value, { other: { call: 1 }, lines: [] });
    assert.deepEqual(entryOf((log) => log.info({ value: { id: 1, customer: failing } })).value, { id: 1, customer: "[unable to serialize]" });
    assert.deepEqual(setup({ paths: ["value.*.phone"] }).entryOf((log) => log.info({
      value: { at: new Date(0), url: new URL("http://a.example/x"), bytes: Buffer.from("a"), none: null },
    })).value, { at: "1970-01-01T00:00:00.000Z", url: "http://a.example/x", bytes: { type: "Buffer", data: [97] }, none: null });
  });

  test(`${name}: custom paths work next to the defaults`, () => {
    const { lineOf } = setup({ paths: ["nationalCode", "customer.address.zip", "*.iban"] });
    const fields = () => ({
      nationalCode: SECRET, customer: { address: { zip: SECRET, city: "c" }, phone: SECRET }, account: { iban: SECRET }, password: SECRET,
    });

    for (const call of [(log) => log.info(fields()), (log) => log.child(fields()).info("m")]) {
      assert.deepEqual(pick(JSON.parse(lineOf(call)), Object.keys(fields())), {
        nationalCode: CENSORED,
        customer: { address: { zip: CENSORED, city: "c" }, phone: CENSORED },
        account: { iban: CENSORED },
        password: CENSORED,
      });
    }
  });

  test(`${name}: replaceDefaults, a custom censor and spread defaults`, () => {
    const replaced = setup({ paths: ["*.iban"], replaceDefaults: true });
    const fields = { password: "p", user: { token: "t", iban: SECRET }, req: { headers: { cookie: "c" } }, body: "b" };

    for (const call of [(log) => log.info(fields), (log) => log.child(fields).info("m")]) {
      assert.deepEqual(pick(replaced.entryOf(call), Object.keys(fields)), {
        ...fields, user: { token: "t", iban: CENSORED },
      });
    }

    const censor = setup({ paths: ["*.iban"], censor: "***" });

    for (const call of [(log) => log.info(fields), (log) => log.child(fields).info("m")]) {
      assert.deepEqual(pick(censor.entryOf(call), Object.keys(fields)), {
        password: "***", user: { token: "***", iban: "***" }, req: { headers: { cookie: "***" } }, body: "***",
      });
    }

    for (const replaceDefaults of [false, true]) {
      const all = setup({ paths: [...sdk.DEFAULT_REDACT_PATHS, "a.b"], replaceDefaults });
      const entry = all.entryOf((log) => log.info({ ...record(SECRET), a: { b: SECRET } }));
      assert.deepEqual(pick(entry), expected);
      assert.deepEqual(entry.a, { b: CENSORED });
    }
  });
}

// The test logger does not keep the text of a line.
for (const name of ["SDK logger", "Payload's pino", "Payload's pino in a worker"]) {
  test(`${name}: large numbers in bindings stay exact`, () => {
    const { log, last } = loggers[name]();
    const note = "a 12345678901234567890 \"b\"";

    log.child({
      n: 12345678901234567890n, phone: SECRET, note, user: { id: 98765432109876543210n, otp: SECRET },
    }).info("m");
    assert.match(last(), /"n":12345678901234567890,/);
    assert.match(last(), /"id":98765432109876543210[,}]/);
    assert.equal(JSON.parse(last()).note, note);
    assert.doesNotMatch(last(), /s3cret/);
  });
}

for (const name of ["test logger", "Payload's pino", "Payload's pino in a worker"]) {
  const setup = (redact) => {
    const { log, last } = loggers[name](redact);

    return {
      log,
      lineOf: (call) => {
        call(log);

        return last();
      },
      messageOf: (call) => {
        call(log);

        return JSON.parse(last()).msg;
      },
    };
  };

  test(`${name}: format arguments are censored`, () => {
    const { lineOf, messageOf } = setup();
    const nested = { password: SECRET, user: { token: SECRET, id: 1 } };

    assert.equal(
      messageOf((log) => log.info({ a: 1 }, "x %j", nested)),
      `x {"password":"${CENSORED}","user":{"token":"${CENSORED}","id":1}}`,
    );
    for (const call of [
      (log) => log.info("x %o", { password: SECRET }),
      (log) => log.info("x %O %j", { a: 1 }, [{ phone: SECRET }]),
      (log) => log.info({ a: 1 }, { password: SECRET }),
      (log) => log.info("x %j", { req: { headers: { cookie: SECRET } }, headers: { authorization: SECRET }, body: SECRET }),
      (log) => log.info("x %j %s", Object.assign(new Error("m"), { params: [SECRET] }), new Error(`Failed query: q\nparams: ${SECRET}`)),
      (log) => log.info("x %j", { err: Object.assign(new Error("m"), { params: [SECRET] }) }),
      (log) => log.info("x %j", { phone: SECRET, toJSON() { return this.phone; } }),
      (log) => log.info("x %j", { phone: SECRET, toJSON() { return { contact: this.phone }; } }),
    ]) assert.doesNotMatch(lineOf(call), /s3cret/);
  });

  test(`${name}: toJSON of a format argument cannot rename a nested value`, () => {
    const { lineOf, messageOf } = setup();
    const user = { phone: SECRET, id: 1 };

    assert.equal(
      messageOf((log) => log.info("%j", { user, toJSON() { return { u: this.user.phone, id: this.user.id }; } })),
      `{"u":"${CENSORED}","id":1}`,
    );
    for (const argument of [
      { user, toJSON() { return { u: this.user }; } },
      { req: { body: SECRET }, toJSON() { return { h: this.req }; } },
      { req: { headers: { cookie: SECRET } }, toJSON() { return { h: this.req.headers }; } },
      { headers: { authorization: SECRET }, toJSON() { return { h: { ...this.headers } }; } },
      { user: { phone: SECRET, toJSON() { return { p: this.phone }; } }, toJSON() { return { u: this.user }; } },
    ]) assert.doesNotMatch(lineOf((log) => log.info("%j", argument)), /s3cret/);
    assert.equal(user.phone, SECRET);
  });

  test(`${name}: custom paths apply to array items in format arguments`, () => {
    class Customer {
      nationalCode = SECRET;
      toJSON() {
        return { code: this.nationalCode };
      }
    }
    const { messageOf } = setup({ paths: ["[0].nationalCode"] });

    assert.equal(messageOf((log) => log.info("%j", [new Customer()])), `[{"code":"${CENSORED}"}]`);
  });

  test(`${name}: custom paths apply to an object in the place of the message`, () => {
    class Customer {
      iban = SECRET;
      id = 1;
      toJSON() {
        return { account: this.iban, id: this.id };
      }
    }
    for (const paths of [["*.iban"], ["msg.iban"], ["*.iban", "customer.code"]]) {
      const { messageOf } = setup({ paths });

      assert.deepEqual(messageOf((log) => log.info({ a: 1 }, new Customer())), { account: CENSORED, id: 1 });
      assert.deepEqual(messageOf((log) => log.info(undefined, new Customer())), { account: CENSORED, id: 1 });
    }

    // With more arguments pino writes the object as text, with paths that start at the object.
    const { messageOf } = setup({ paths: ["iban"] });

    assert.ok(messageOf((log) => log.info({ a: 1 }, new Customer(), "x")).startsWith(`{"account":"${CENSORED}","id":1}`));
  });

  test(`${name}: the redact option of a child censors values with toJSON`, () => {
    class Customer {
      nationalCode = SECRET;
      toJSON() {
        return { code: this.nationalCode };
      }
    }
    const { lineOf } = setup();
    const redact = ["*.nationalCode"];

    for (const call of [
      (log) => log.child({ value: new Customer() }, { redact }).info("m"),
      (log) => log.child({}, { redact }).info({ value: new Customer() }),
      (log) => log.child({}, { redact }).child({ value: new Customer() }).info("m"),
      (log) => log.child({}, { redact, serializers: { value: () => new Customer() } }).info({ value: 1 }),
      (log) => {
        const child = log.child({}, { redact });
        child.setBindings({ value: new Customer() });
        child.info("m");
      },
    ]) assert.deepEqual(JSON.parse(lineOf(call)).value, { code: "[Redacted]" });
  });

  test(`${name}: remove and a censor function of a child apply to what toJSON reads`, () => {
    class Customer {
      #address = { zip: SECRET, city: "c" };
      code = SECRET;
      profile = { iban: SECRET, name: "n" };
      get address() {
        return this.#address;
      }
      toJSON() {
        return { a: this.code, b: this.profile, c: this.#read() };
      }
      #read() {
        return this.#address;
      }
    }
    class Plain extends Customer {
      toJSON() {
        return { a: this.code, b: this.profile };
      }
    }
    const { lineOf } = setup();
    const lastFour = (value) => `*${String(value).slice(-4)}`;

    for (const [options, written] of [
      [{ paths: ["*.code", "*.profile.iban"], remove: true }, { b: { name: "n" } }],
      [{ paths: ["value.code", "value.profile.iban"], censor: lastFour }, { a: "*cret", b: { iban: "*cret", name: "n" } }],
      [{ paths: ["value.*.iban", "value.code"], censor: lastFour }, { a: "*cret", b: { iban: "*cret", name: "n" } }],
    ]) {
      const value = new Plain();

      assert.deepEqual(JSON.parse(lineOf((log) => log.child({}, { redact: options }).info({ value }))).value, written);
      assert.deepEqual([value.code, value.profile.iban], [SECRET, SECRET]);
    }

    // The instance needs its private field, and pino changes nothing that is its own.
    for (const [options, c] of [
      [{ paths: ["*.address.zip"], remove: true }, { city: "c" }],
      [{ paths: ["value.address.zip"], censor: lastFour }, { zip: "*cret", city: "c" }],
      [{ paths: ["value.address.*"], censor: (value) => value.toUpperCase() }, { zip: "S3CRET", city: "C" }],
    ]) {
      const value = new Customer();

      assert.deepEqual(JSON.parse(lineOf((log) => log.child({}, { redact: options }).info({ value }))).value, {
        a: SECRET, b: { iban: SECRET, name: "n" }, c,
      });
      assert.deepEqual(value.address, { zip: SECRET, city: "c" });
    }
  });

  test(`${name}: remove and a censor function of a child reach a value with toJSON that is deeper in the field`, () => {
    class Doc {
      #values;
      constructor(values) {
        this.#values = values;
      }
      toJSON() {
        return { ...this.#values };
      }
    }
    const value = [new Doc({ id: 7, phone: SECRET, address: new Doc({ zip: SECRET }) })];
    const upper = (text, path) => `${path.join(".")} ${String(text).toUpperCase()}`;
    // It fails on a value that is not a text.
    const strict = (text, path) => `${path.join(".")} ${text.toUpperCase()}`;
    const { lineOf } = setup();

    for (const [redact, written] of [
      [{ paths: ["value[*].phone"], remove: true }, { id: 7, address: { zip: SECRET } }],
      [{ paths: ["value[*].phone"], censor: upper }, { id: 7, phone: "value.0.phone S3CRET", address: { zip: SECRET } }],
      [{ paths: ["value[*].address.zip"], censor: upper }, { id: 7, phone: SECRET, address: { zip: "value.0.address.zip S3CRET" } }],
      [{ paths: ["value[0].address.*"], censor: strict }, { id: 7, phone: SECRET, address: { zip: "value.0.address.zip S3CRET" } }],
      [{ paths: ["value[*].address"], censor: "#" }, { id: 7, phone: SECRET, address: "#" }],
    ]) {
      assert.deepEqual(JSON.parse(lineOf((log) => log.child({}, { redact }).info({ value }))).value, [written]);
      assert.deepEqual(JSON.parse(JSON.stringify(value)), [{ id: 7, phone: SECRET, address: { zip: SECRET } }]);
    }
  });

  test(`${name}: a path with a name and one with a wildcard censor the same place, and change no object of the caller`, () => {
    class Doc {
      #values;
      constructor(values) {
        this.#values = values;
      }
      toJSON() {
        return { ...this.#values };
      }
    }
    const paths = ["value.customer.name", "value.*.address.zip", "*.*.geo.lat"];
    const values = { id: 1, name: SECRET };
    const written = { customer: { id: 1, name: CENSORED, address: { zip: CENSORED, city: "c" }, geo: { lat: CENSORED } } };
    const instances = {
      customer: new Doc({ ...values, address: new Doc({ zip: SECRET, city: "c" }), geo: new Doc({ lat: SECRET }) }),
    };
    const plain = JSON.parse(JSON.stringify(instances));
    const frozen = JSON.parse(JSON.stringify(instances), (_key, item) => Object.freeze(item));

    for (const order of [paths, paths.toReversed()]) {
      const { lineOf } = setup({ paths: order });

      for (const value of [instances, plain, frozen]) {
        const before = JSON.stringify(value);

        assert.deepEqual(JSON.parse(lineOf((log) => log.info({ value }))).value, written);
        assert.deepEqual(JSON.parse(lineOf((log) => log.child({ value }).info("m"))).value, written);
        assert.equal(JSON.stringify(value), before);
      }
    }
  });

  test(`${name}: a path goes into a list whose class has a toJSON`, () => {
    class List extends Array {
      toJSON() {
        return [...this];
      }
    }
    const items = List.from([{ id: 1, phone: SECRET }]);
    const { lineOf } = setup({ paths: ["value.items[*].phone"] });

    assert.deepEqual(JSON.parse(lineOf((log) => log.info({ value: { id: 1, items } }))).value, {
      id: 1, items: [{ id: 1, phone: CENSORED }],
    });
    assert.equal(items[0].phone, SECRET);
  });

  test(`${name}: format arguments keep their text and number form`, () => {
    class Named {
      token = SECRET;
      toString() {
        return "named";
      }
    }
    for (const redact of [undefined, { paths: ["*.iban", "nationalCode"] }]) {
      const { messageOf } = setup(redact);
      const text = messageOf((log) => log.info("%s|%s|%d|%s", new TypeError("bad"), new URL("http://a.example/"), new Date(5), new Named()));

      assert.equal(text, "TypeError: bad|http://a.example/|5|named");
      assert.equal(messageOf((log) => log.info("%j", new URL("http://a.example/"))), "\"http://a.example/\"");
      assert.equal(messageOf((log) => log.info("%j", { iban: "i", nested: { a: [1] } })), "{\"iban\":\"i\",\"nested\":{\"a\":[1]}}");
    }
  });

  test(`${name}: custom paths apply to format arguments`, () => {
    const { lineOf } = setup({ paths: ["*.iban", "nationalCode"] });
    class Customer {
      nationalCode = SECRET;
      toJSON() {
        return { code: this.nationalCode };
      }
    }

    for (const call of [
      (log) => log.info("%j", { nationalCode: SECRET, account: { iban: SECRET } }),
      (log) => log.info("%j", { phone: "p", nationalCode: SECRET, account: { iban: SECRET } }),
      (log) => log.info("%j", new Customer()),
    ]) assert.doesNotMatch(lineOf(call), /s3cret/);
  });

  test(`${name}: the result of a serializer is censored`, () => {
    const request = Object.create({ headers: { authorization: SECRET, host: "h" } }, {
      body: { value: SECRET, enumerable: true },
    });
    const serializers = {
      req: (req) => ({ headers: { ...req.headers }, body: req.body }),
      user: (user) => ({ phone: user.name }),
      err: (error) => ({ message: error.message, phone: error.phone }),
      token: () => SECRET,
    };
    const fields = { req: request, user: { name: SECRET }, err: Object.assign(new Error("m"), { phone: SECRET }), token: "t" };

    const { lineOf } = setup();

    for (const call of [
      (log) => log.child({}, { serializers }).info(fields, "m"),
      (log) => log.child({}, { serializers }).child({ a: 1 }).info(fields, "m"),
      (log) => log.child({ a: 1 }).child(fields, { serializers }).info("m"),
      (log) => log.child({}, { serializers }).child(fields).info("m"),
      (log) => {
        const child = log.child({}, { serializers });
        child.setBindings(fields);
        child.info("m");
      },
    ]) {
      const line = lineOf(call);
      assert.doesNotMatch(line, /s3cret/);
      const { req, user, err, token } = JSON.parse(line);
      assert.deepEqual({ req, user, err, token }, {
        req: { headers: { authorization: CENSORED, host: "h" }, body: CENSORED },
        user: { phone: CENSORED },
        err: { message: "m", phone: CENSORED },
        token: CENSORED,
      });
    }
  });

  test(`${name}: a serializer in bindings can return a value with toJSON`, () => {
    class Contact {
      phone = SECRET;
      toJSON() {
        return { contact: this.phone };
      }
    }
    const serializers = { user: () => new Contact() };

    for (const call of [
      (log) => log.child({ user: 1 }, { serializers }),
      (log) => log.child({}, { serializers }).child({ user: 1 }),
      (log) => {
        const child = log.child({}, { serializers });
        child.setBindings({ user: 1 });

        return child;
      },
    ]) {
      const { log, last } = loggers[name]();
      log.info("first line");
      call(log).info("m");
      assert.deepEqual(JSON.parse(last()).user, { contact: CENSORED });
    }
  });

  test(`${name}: a log formatter of a child runs before the redaction`, () => {
    const { lineOf } = setup();
    const line = lineOf((log) => log
      .child({}, { formatters: { log: ({ code, ...rest }) => ({ ...rest, user: { otp: code } }) } })
      .info({ code: SECRET, a: 1 }, "m"));

    assert.doesNotMatch(line, /s3cret/);
    assert.equal(JSON.parse(line).a, 1);
  });
}

test("options that Payload's pino gets with more serializers or a log formatter still censor", () => {
  sdk.configureLogger({ service: "test", destination: { write() {} }, force: true });
  const { options } = sdk.getPayloadLoggerConfig();
  const lines = [];
  const destination = { write: (line) => lines.push(line) };
  const log = payloadPino()({
    ...options,
    serializers: { ...options.serializers, user: (user) => ({ phone: user.name }) },
    formatters: { ...options.formatters, log: (fields) => ({ ...fields, account: { otp: SECRET } }) },
  }, destination);

  log.info({ user: { name: SECRET } }, "m");
  log.child({ a: 1 }).info({ user: { name: SECRET } }, "m");
  for (const line of lines) {
    assert.doesNotMatch(line, /s3cret/);
    assert.deepEqual(JSON.parse(line).user, { phone: CENSORED });
  }
  assert.equal(lines.length, 2);
});

test("paths that a caller adds to the options for Payload censor values with toJSON", () => {
  class Customer {
    nationalCode = SECRET;
    toJSON() {
      return { code: this.nationalCode };
    }
  }
  sdk.configureLogger({ service: "test", destination: { write() {} }, force: true });
  const { options } = sdk.getPayloadLoggerConfig();
  const lines = [];
  const log = payloadPino()(
    { ...options, redact: { ...options.redact, paths: [...options.redact.paths, "*.nationalCode"] } },
    { write: (line) => lines.push(line) },
  );

  log.info({ value: new Customer() });
  log.child({ value: new Customer() }).info("m");
  assert.deepEqual(lines.map((line) => JSON.parse(line).value), [{ code: CENSORED }, { code: CENSORED }]);
});

test("base fields stay censored when a caller replaces the formatters for Payload", () => {
  sdk.configureLogger({ service: "test", destination: { write() {} }, force: true });
  const { options } = sdk.getPayloadLoggerConfig();
  const lines = [];
  const create = () => payloadPino()({
    ...options, base: { ...options.base, token: SECRET, region: "eu" }, formatters: { level: options.formatters.level },
  }, { write: (line) => lines.push(line) });

  create().info("m");
  create().child({ a: 1 }).info("m");
  const parent = create();
  parent.child({ a: 1 });
  parent.info("m");
  const bound = create();
  bound.setBindings({ phone: SECRET });
  bound.info("m");
  assert.equal(lines.length, 4);
  for (const line of lines) {
    assert.doesNotMatch(line, /s3cret/);
    assert.equal(JSON.parse(line).token, CENSORED);
    assert.equal(JSON.parse(line).region, "eu");
  }
});

test("the limit of the first child of a raw logger that has written no line: only its text is censored", () => {
  class Contact {
    phone = SECRET;
    toJSON() {
      return { contact: this.phone };
    }
  }
  const lines = [];
  sdk.configureLogger({ service: "test", destination: { write() {} }, force: true });
  const { options } = sdk.getPayloadLoggerConfig();
  const create = () => payloadPino()(options, { write: (line) => lines.push(line) });
  const bindings = () => ({ value: new Contact(), error: Object.assign(new Error("m"), { params: ["p"] }) });
  const entry = () => JSON.parse(lines.at(-1));

  create().child(bindings()).info("m");
  assert.deepEqual([entry().value, entry().error], [{ contact: SECRET }, { params: ["p"] }]);

  // One line, or one child, is enough to protect the next ones.
  for (const start of [(log) => log.info("first"), (log) => log.child({})]) {
    const log = create();
    start(log);
    log.child(bindings()).info("m");
    assert.deepEqual(entry().value, { contact: CENSORED });
    assert.equal(entry().error.message, "m");
    assert.equal("params" in entry().error, false);
  }
});

test("the first child of a raw logger is censored too", () => {
  const lines = [];
  sdk.configureLogger({ service: "test", destination: { write() {} }, force: true });
  const { options } = sdk.getPayloadLoggerConfig();
  const create = () => payloadPino()(options, { write: (line) => lines.push(line) });

  create().child({ user: { phone: SECRET, id: 1 } }).info("m");
  assert.deepEqual(JSON.parse(lines[0]).user, { phone: CENSORED, id: 1 });

  create().child({ note: { toJSON: () => ({ phone: SECRET }) } }).info("m");
  assert.deepEqual(JSON.parse(lines[1]).note, { phone: CENSORED });

  // This version of pino does not escape the keys of bindings. Text that cannot be read back is dropped.
  create().child({ module: "a" }).child({ "a \"b\"": 1, token: SECRET }).info("m");
  assert.doesNotMatch(lines[2], /s3cret/);
  const { module, bindings } = JSON.parse(lines[2]);
  assert.deepEqual({ module, bindings }, { module: "a", bindings: "[unable to serialize]" });
});

test("native values are logged as JSON writes them", () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("fixtures/native-values.mjs", import.meta.url))], { stdio: "pipe" });
});

test("getPayloadLoggerConfig returns only the custom paths", () => {
  const configure = (redact) => {
    sdk.configureLogger({ service: "test", redact, destination: { write() {} }, force: true });

    return sdk.getPayloadLoggerConfig().options.redact;
  };

  assert.deepEqual(configure(), { paths: [], censor: CENSORED });
  assert.deepEqual(configure({ paths: ["a.b", "*.iban"] }).paths, ["a.b", "*.iban"]);
  assert.deepEqual(configure({ paths: ["password", "a.b"] }).paths, ["a.b"]);
  assert.deepEqual(configure({ paths: ["password", "a.b"], replaceDefaults: true }).paths, ["password", "a.b"]);
});

test("the state of an installed 5.1.0 copy still works", () => {
  const key = Symbol.for("@nexload-sdk/logger/state");
  const previous = globalThis[key];
  const pino = createRequire(import.meta.url)("pino");
  const lines = [];
  const options = {
    redact: { paths: [...sdk.DEFAULT_REDACT_PATHS], censor: CENSORED },
    serializers: { err: (error) => ({ message: error.message }) },
    mixin: () => ({}),
    level: "info",
    base: { service: "old", pid: 1 },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
  };
  const destination = { write: (line) => lines.push(line) };

  globalThis[key] = {
    configured: { logger: pino({ ...options, customLevels: { success: 35 } }, destination), config: { options, destination } },
  };
  try {
    sdk.logger.child({ phone: SECRET }).success({ user: { token: SECRET } }, "m");
    assert.equal(lines.length, 1);
    assert.doesNotMatch(lines[0], /s3cret/);
    const config = sdk.getPayloadLoggerConfig();
    assert.equal(config.options.base.service, "old");
    assert.deepEqual(config.options.redact, options.redact);
    payloadPino()(config.options, destination).info({ token: SECRET });
    assert.doesNotMatch(lines[1], /s3cret/);
  } finally {
    globalThis[key] = previous;
  }
});
