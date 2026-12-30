import assert from "node:assert/strict";
import test from "node:test";

import { stringifyHealthJson, toHealthJson } from "../dist/index.js";

function report({ details, error, metrics = {}, ...rest }) {
  return {
    schemaVersion: "2.0",
    service: { name: "test" },
    scope: "diagnostics",
    status: "ok",
    observedAt: "2026-01-01T00:00:00.000Z",
    durationMs: 1,
    runtime: { name: "node" },
    summary: { ok: 1, degraded: 0, unhealthy: 0, total: 1, criticalFailed: 0, nonCriticalFailed: 0 },
    checks: [{
      name: "check",
      scope: "diagnostics",
      status: "ok",
      critical: true,
      observedAt: "2026-01-01T00:00:00.000Z",
      durationMs: 1,
      timedOut: false,
      attempt: 1,
      metrics,
      details,
      error,
    }],
    metrics: [],
    ...rest,
  };
}

/** The details as a client of the route reads them. */
function details(value, options = {}) {
  const text = stringifyHealthJson(report({ details: value }), { includeDetails: true, ...options });

  return JSON.parse(text).checks[0].details;
}

const target = (text, redactUrls) => details({ target: text }, redactUrls && { redaction: { redactUrls } }).target;

test("credentials in a URL are removed", () => {
  assert.equal(target("postgres://user:pass@db:5432/x?sslmode=1"), "postgres://db:5432/x");
  assert.equal(target("redis://:pass@cache:6379/0"), "redis://cache:6379/0");
  assert.equal(target("https://token@h.test/a?key=1#part"), "https://h.test/a");
  assert.equal(target("https://user:p@ss@h.test/a"), "https://h.test/a");
  assert.equal(target("mongodb+srv://user:pass@db.test"), "mongodb+srv://db.test");
  assert.equal(target("postgres://user:pass@a:5432,b:5432/x"), "postgres://a:5432,b:5432/x");
});

test("credentials are removed when the end of the password is not clear", () => {
  const texts = [
    "postgres://user:pass@a:5432,b:5432/x",
    "postgres://user:pa/ss@db/x",
    "postgres://user:pa#ss@db/x",
    "postgres://user:pa?ss@db/x",
    "postgres://user:pa ss@db/x",
    "cannot reach postgres://user:pa ss@db/x now",
    "postgres://us er:pass@db/x",
    // These parse as a URL with the host "user" or "us".
    "postgres://user:12/pass@db/x",
    "postgres://user:12#pass@db/x",
    "https://user:12\\pass@db/x",
    "postgres://us/er:pass@db/x",
    "postgres://user:pass@db/pa@ss/x",
    "cannot reach postgres://user:pass@db/x",
    "error: postgres://user:pass@db/x",
    "https://h.test/a failed, then redis://:pass@cache:6379/0",
    "https://h.test/a,redis://:pass@cache:6379/0",
    "redis://:pass@a:1,redis://:pass@b:2",
    "{\"url\":\"redis://user:pass@cache\"}",
    "jdbc:postgresql://user:pass@db/x",
    "postgres://a:1,b:2/x?user=user&password=pass",
  ];

  for (const redactUrls of ["query", "origin", "full"]) {
    for (const text of texts) {
      assert.doesNotMatch(target(text, redactUrls), /user|er:|pa(?!rt)|ss|12/, `${redactUrls}: ${text}`);
    }
  }

  assert.equal(target("postgres://user:pa/ss@db/x"), "[redacted-url]");
});

test("the text around a URL stays", () => {
  assert.equal(target("cannot reach postgres://user:pass@db/x now"), "cannot reach postgres://db/x now");
  assert.equal(target("see https://h.test/a?token=1 failed\nhttps://h.test/b"), "see https://h.test/a failed\nhttps://h.test/b");
  assert.equal(target("(see \"https://h.test/a\")"), "(see \"https://h.test/a\")");
  assert.equal(target("see https://h.test is down, mail ops@h.test"), "see https://h.test is down, mail ops@h.test");
  assert.equal(target("https://h.test is down"), "https://h.test is down");
  assert.equal(target("cannot reach https://h.test/a now", "full"), "cannot reach [redacted-url] now");
  assert.equal(target("https://h.test/@scope/pkg"), "https://h.test/@scope/pkg");
});

test("a value that starts with a URL is one URL, also with a space in it", () => {
  const texts = {
    "https://h.test/my file?token=abc": ["https://h.test/my file", "https://h.test"],
    "https://h.test/my file#token=abc": ["https://h.test/my file", "https://h.test"],
    "https://h.test/cb?password=correct horse": ["https://h.test/cb", "https://h.test"],
    "https://h.test/cb?next=https://b.test/&password=correct horse": ["https://h.test/cb", "https://h.test"],
    "https://h.test/cb?password=correct horse\nhttps://b.test/": ["https://h.test/cb", "https://h.test"],
    "postgres://db/x?password=my pass": ["postgres://db/x", "postgres://db"],
    "postgres://a:1,b:2/x?password=my pass": ["postgres://a:1,b:2/x", "postgres://a:1,b:2"],
    "jdbc:postgresql://db/x?password=my pass": ["jdbc:postgresql://db/x", "jdbc:postgresql://db", "jdbc:[redacted-url]"],
    " https://h.test/my file?token=abc": [" https://h.test/my file", " https://h.test", " [redacted-url]"],
    "https://my token@h.test/a": ["[redacted-url]", "[redacted-url]"],
    "https://h.test/my file?mail=a@b.test": ["[redacted-url]", "[redacted-url]"],
  };

  for (const [text, [query, origin, full = "[redacted-url]"]] of Object.entries(texts)) {
    assert.deepEqual([target(text), target(text, "origin"), target(text, "full")], [query, origin, full], text);
  }
});

test("parameters after a semicolon are removed", () => {
  const texts = {
    "jdbc:sqlserver://h:1433;user=sa;password=x": ["jdbc:sqlserver://h:1433", "jdbc:sqlserver://h:1433"],
    "jdbc:sqlserver://h:1433;encrypt;User Id=sa;password=my pass": ["jdbc:sqlserver://h:1433;encrypt", "jdbc:sqlserver://h:1433"],
    "jdbc:sqlserver://h;user=sa;password=p@ss": ["jdbc:[redacted-url]", "jdbc:[redacted-url]"],
    "cannot reach jdbc:sqlserver://h;password=x now": ["cannot reach jdbc:sqlserver://h now", "cannot reach jdbc:sqlserver://h now"],
    "https://h.test/a;session=abc/b": ["https://h.test/a", "https://h.test"],
    "https://h.test/a;b/c": ["https://h.test/a;b/c", "https://h.test"],
    "postgres://us;er@db/x": ["[redacted-url]", "[redacted-url]"],
  };

  for (const [text, [query, origin]] of Object.entries(texts)) {
    assert.deepEqual([target(text), target(text, "origin")], [query, origin], text);
  }
});

test("a host written as a list of properties is hidden", () => {
  for (const mode of ["query", "origin", "full"]) {
    assert.equal(target("jdbc:mysql://(host=a,user=u,password=p)/db", mode), "jdbc:[redacted-url]");
    assert.equal(target("mysql://address=(host=a)(password=p/q)/db", mode), "[redacted-url]");
    assert.equal(target("cannot reach mysql://(host=a,password=p)/db now", mode), "cannot reach [redacted-url] now");
  }

  assert.equal(target("https://h.test/a(b=c)"), "https://h.test/a(b=c)");
});

test("origin, full and none", () => {
  assert.equal(target("https://h.test/a?b", "origin"), "https://h.test");
  assert.equal(target("redis://:p@cache:6379/0", "origin"), "redis://cache:6379");
  assert.equal(target("https://h.test/a?b", "full"), "[redacted-url]");
  assert.equal(target("https://user:pass@h.test/a?b", "none"), "https://user:pass@h.test/a?b");
});

test("text that is no URL stays", () => {
  for (const redactUrls of ["query", "origin", "full"]) {
    for (const text of ["note: is it up?", "user@h.test", "", "a://"]) {
      if (text === "a://" && redactUrls === "full") continue;
      assert.equal(target(text, redactUrls), text);
    }
  }
});

test("long text is cleaned in linear time", () => {
  const texts = ["a".repeat(500_000), `${"a".repeat(500_000)}!://`, `a://${":".repeat(500_000)}`, "a://b ".repeat(80_000), "see a://b ".repeat(50_000), `a://${";b".repeat(200_000)}`, `a://${"(".repeat(500_000)}`];
  const start = performance.now();

  for (const text of texts) assert.equal(target(text), text);

  assert.ok(performance.now() - start < 3_000);
});

test("secret names", () => {
  const names = [
    "token", "accessToken", "dsn", "sentryDsn", "SENTRY_DSN", "databaseUrl", "database_url", "DATABASE_URI",
    "connectionString", "connection-string", "apiKey", "x-api-key", "clientSecret", "password", "Authorization", "cookie",
  ];
  const kept = { connections: 5, stringLength: 3, recordsNumber: 2, url: "up" };

  assert.deepEqual(
    details({ ...Object.fromEntries(names.map((name) => [name, "value"])), ...kept }),
    { ...Object.fromEntries(names.map((name) => [name, "[redacted]"])), ...kept }
  );
  assert.deepEqual(details({ token: { a: 1 }, nested: [{ password: 1 }] }), { token: "[redacted]", nested: [{ password: "[redacted]" }] });
  assert.deepEqual(details({ token: "a" }, { redaction: { redactSecrets: false } }), { token: "a" });
  assert.deepEqual(details({ token: "a" }, { redaction: { redactSecrets: undefined, redactUrls: undefined } }), { token: "[redacted]" });
});

class Money {
  #amount = 5;

  toJSON() {
    return { amount: this.#amount, source: "redis://:pass@cache", password: "a" };
  }
}

test("ordinary values survive", () => {
  assert.deepEqual(details({
    at: new Date(0),
    invalid: new Date(Number.NaN),
    url: new URL("postgres://user:pass@db:5432/x?a=1"),
    big: 10n,
    error: new TypeError("postgres://user:pass@db"),
    map: new Map([["a", 1n], ["token", "a"], [1, "b"]]),
    set: new Set([1n, "redis://:pass@cache"]),
    money: new Money(),
    nothing: null,
    flag: false,
    list: [undefined, () => 1, Symbol("a")],
    run() {},
  }), {
    at: "1970-01-01T00:00:00.000Z",
    invalid: null,
    url: "postgres://db:5432/x",
    big: "10",
    error: "TypeError",
    map: { a: "1", token: "[redacted]", 1: "b" },
    set: ["1", "redis://cache"],
    money: { amount: 5, source: "redis://cache", password: "[redacted]" },
    nothing: null,
    flag: false,
    list: [null, null, null],
  });
});

test("a URL used as a name loses its credentials", () => {
  assert.deepEqual(details({ "redis://:pass@cache:6379": "up" }), { "redis://cache:6379": "up" });
});

test("names that become the same keep their entries", () => {
  assert.deepEqual(
    details({ "https://a.test/": "up", "https://b.test/": "down" }, { redaction: { redactUrls: "full" } }),
    { "[redacted-url]": "up", "[redacted-url] (2)": "down" }
  );
  assert.deepEqual(
    details({ "https://a.test/x?id=1": 1, "https://a.test/x (2)": 2, "https://a.test/x?id=2": 3, "https://a.test/x?id=3": 4 }),
    { "https://a.test/x": 1, "https://a.test/x (2)": 2, "https://a.test/x (3)": 3, "https://a.test/x (4)": 4 }
  );
  assert.deepEqual(details({ map: new Map([[1, "a"], ["1", "b"]]) }), { map: { 1: "a", "1 (2)": "b" } });
});

test("cycles and throwing getters give a report", () => {
  const shared = { a: 1 };
  const cycle = { first: shared, second: shared, list: [shared] };
  cycle.self = cycle;
  cycle.list.push(cycle.list);
  const self = { b: 1n, toJSON() { return this; } };
  const endless = () => ({ toJSON: () => ({ next: endless() }) });
  let deep = {};
  for (let index = 0; index < 50_000; index += 1) deep = { deep };
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();

  assert.deepEqual(details({
    cycle,
    broken: { ok: 1, get value() { throw new Error("no"); } },
    json: { toJSON() { throw new Error("no"); } },
    proxy,
    self,
  }), {
    cycle: { first: { a: 1 }, second: { a: 1 }, list: [{ a: 1 }, "[circular]"], self: "[circular]" },
    broken: { ok: 1, value: "[unserializable]" },
    json: "[unserializable]",
    proxy: "[unserializable]",
    self: { b: "1" },
  });
  assert.match(JSON.stringify(details({ deep, endless: endless() })), /"\[unserializable\]"/);
});

test("redact false changes no text and still never throws", () => {
  const value = { target: "postgres://user:pass@db/x?a=1", token: "a", big: 1n, at: new Date(0), error: new Error("no") };
  value.self = value;

  assert.deepEqual(details(value, { redact: false }), {
    target: "postgres://user:pass@db/x?a=1",
    token: "a",
    big: "1",
    at: "1970-01-01T00:00:00.000Z",
    error: "Error",
    self: "[circular]",
  });
  assert.deepEqual(
    JSON.parse(stringifyHealthJson(report({ resources: { big: 1n, token: "a" } }), { redact: false })).resources,
    { big: "1", token: "a" }
  );
});

test("allowedDetailKeys and nested lists", () => {
  assert.deepEqual(details({
    pools: [[{ name: "a", size: 1, url: "redis://:pass@cache" }], [{ name: "b" }]],
    size: 2,
    map: new Map([["name", "c"], ["size", 3]]),
  }, { redaction: { allowedDetailKeys: ["pools", "map", "name", "url"] } }), {
    pools: [[{ name: "a", url: "redis://cache" }], [{ name: "b" }]],
    map: { name: "c" },
  });
});

test("details are left out by default and the report is not changed", () => {
  const input = report({ details: { token: "a", nested: { at: new Date(0) } }, resources: { token: "a" } });
  const copy = structuredClone(input);

  assert.equal(toHealthJson(input).checks[0].details, undefined);
  toHealthJson(input, { includeDetails: true });
  assert.deepEqual(input, copy);
});

test("errors, stacks and resources", () => {
  const error = {
    code: "FAILED",
    message: "cannot reach postgres://user:pass@db/x",
    causeName: "Error",
    causeMessage: "redis://:pass@cache",
    stack: "Error: redis://:pass@cache\n    at run (file:///app/node_modules/@scope/a.js:10:5)",
  };
  const read = (options) => toHealthJson(report({ error, resources: { token: "a", url: "redis://:pass@cache" } }), options);
  const hidden = read();

  assert.deepEqual(hidden.checks[0].error, {
    code: "FAILED", message: "Health check failed.", causeName: "Error", causeMessage: undefined, stack: undefined,
  });
  assert.deepEqual(hidden.resources, { token: "[redacted]", url: "redis://cache" });

  const redaction = { includeStack: true, includeErrorMessage: true };
  assert.deepEqual(read({ redaction }).checks[0].error, {
    code: "FAILED",
    message: "cannot reach postgres://db/x",
    causeName: "Error",
    causeMessage: "redis://cache",
    stack: "Error: redis://cache\n    at run (file:///app/node_modules/@scope/a.js:10:5)",
  });
  assert.deepEqual(read({ redaction, redact: false }).checks[0].error, error);
  assert.equal(read({ redact: false }).checks[0].error.message, "Health check failed.");
});

test("the frames of a stack keep file and line", () => {
  const frames = [
    "Error: no",
    "    at A (file:///app/node_modules/.pnpm/@nexload-sdk+healthcheck@3.0.0/node_modules/@nexload-sdk/healthcheck/dist/index.js:10:5)",
    "    at async file:///C:/app/node_modules/@scope/a.js:3:4",
    "    at B (webpack-internal:///(rsc)/./node_modules/.pnpm/@scope+a@1.0.0/node_modules/@scope/a.js:3:4)",
    "    at D (turbopack:///[project]/node_modules/.pnpm/@scope+a@1.0/a.js:1:2)",
    "    at C (/app/node_modules/.pnpm/@scope+a@1.0.0/a.js:3:4)",
    "    at node:internal/process/task_queues:105:5",
  ].join("\n");
  const read = (stack) => toHealthJson(report({ error: { code: "FAILED", message: "no", stack } }), {
    redaction: { includeStack: true },
  }).checks[0].error.stack;

  assert.equal(read(frames), frames);
  assert.equal(read("at file:///app/a.js,redis://:pass@cache"), "at [redacted-url]");
  assert.equal(read("at file://user:pa/ss@h/a.js"), "at [redacted-url]");
});

test("metrics that JSON does not know give a report", () => {
  const input = report({
    metrics: { rows: 1n, tokens: 2, at: new Date(0) },
  });
  input.metrics = [{ name: "rows", value: 3n, labels: { url: "https://h.test/a?b" } }];
  const output = JSON.parse(stringifyHealthJson(input));

  assert.deepEqual(output.checks[0].metrics, { rows: "1", tokens: 2, at: "1970-01-01T00:00:00.000Z" });
  assert.deepEqual(output.metrics, [{ name: "rows", value: "3", labels: { url: "https://h.test/a?b" } }]);
});
