import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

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
    const { log, last, ...rest } = create(redact, base);
    const lineOf = (call) => {
      call(log);

      return last();
    };

    return { log, lineOf, entryOf: (call) => JSON.parse(lineOf(call)), ...rest };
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
    const { lineOf, log } = setup();

    // The first child of a raw logger that the SDK did not build is only read as text.
    log.child({});
    for (const call of [
      (target) => target.info({ value: new Contact() }),
      (target) => target.child({ value: new Contact() }).info("m"),
      (target) => target.child({ a: 1 }).child({ value: new Contact() }).info("m"),
    ]) assert.deepEqual(JSON.parse(lineOf(call)).value, { contact: CENSORED });
  });

  test(`${name}: an error in bindings is written like err`, () => {
    const { entryOf, log } = setup();
    const error = Object.assign(new Error("m"), { params: [SECRET], code: "23505" });

    log.child({});
    for (const key of ["error", "err"]) {
      const written = entryOf((target) => target.child({ [key]: error }).info("m"))[key];
      assert.equal(written.message, "m");
      assert.equal(written.code, "23505");
      assert.equal("params" in written, false);
    }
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

for (const name of ["test logger", "Payload's pino"]) {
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
