import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import {
  createHealthManager,
  httpCheck,
  STRICT_READINESS_HTTP_STATUS_POLICY
} from "../dist/index.js";
import { createHealthRoute, createMetricsRoute } from "../dist/http.js";
import { check, hang, manager } from "./support/helpers.mjs";

const JSON_TYPE = "application/json; charset=utf-8";
const request = (headers) => new Request("https://example.com/api/health", { headers });

const report = (values = {}) => ({
  schemaVersion: "2.0",
  service: { name: "web" },
  scope: "readiness",
  status: "ok",
  observedAt: "2026-01-01T00:00:00.000Z",
  durationMs: 1.234,
  runtime: { name: "unknown" },
  summary: { ok: 1, degraded: 0, unhealthy: 0, total: 1, criticalFailed: 0, nonCriticalFailed: 0 },
  checks: [],
  metrics: [],
  ...values,
});

/** Gives a constant report and records the arguments of each run. */
function stubManager(values) {
  const calls = [];

  return {
    calls,
    run: async (...args) => {
      calls.push(args);

      return report(values);
    },
  };
}

const metricsOptions = { contentType: "text/plain", serialize: (value) => `status ${value.status}\n` };

test("a prerender stops before a check runs", async () => {
  // Next.js ends a prerender by throwing its own value from `request.headers`.
  const bailout = { digest: "bailout" };
  const prerendered = new Proxy(request(), {
    get(target, property) {
      if (property === "headers") throw bailout;

      return Reflect.get(target, property, target);
    },
  });
  const protections = [
    undefined,
    { bearerToken: "abc" },
    { bearerToken: undefined, onMissingToken: "unavailable" },
  ];

  for (const protect of protections) {
    const stub = stubManager();
    const routes = [
      createHealthRoute(stub, { scope: "readiness", protect }),
      createMetricsRoute(stub, { ...metricsOptions, protect }),
    ];

    for (const { GET, HEAD } of routes) {
      for (const handler of [GET, HEAD]) {
        await assert.rejects(handler(prerendered), (error) => error === bailout);
      }
    }

    assert.deepEqual(stub.calls, []);
  }
});

test("formats", async () => {
  const stub = stubManager({ checks: [{ name: "db", status: "ok", details: { rows: 1 }, metrics: {} }] });
  const json = await createHealthRoute(stub, { scope: "readiness" }).GET(request());
  const [db] = (await json.json()).checks;

  assert.equal(json.status, 200);
  assert.equal(json.headers.get("content-type"), JSON_TYPE);
  assert.equal(json.headers.get("cache-control"), "no-store, max-age=0");
  assert.equal(json.headers.get("x-health-status"), "ok");
  assert.equal(json.headers.get("x-health-scope"), "readiness");
  assert.equal(json.headers.get("x-health-duration-ms"), "1.23");
  assert.equal(json.headers.get("x-health-service"), "web");
  assert.equal(json.headers.has("x-health-instance"), false);
  assert.equal(db.name, "db");
  assert.equal("details" in db, false);

  const summary = await createHealthRoute(stub, { scope: "readiness", format: "summary" }).GET(request());
  const { status, scope, observedAt, durationMs, summary: counts } = report();

  assert.equal(summary.headers.get("content-type"), JSON_TYPE);
  assert.deepEqual(await summary.json(), { status, scope, observedAt, durationMs, summary: counts });
});

test("includeDetails and headers can be functions", async () => {
  const seen = [];
  const route = createHealthRoute(stubManager({ checks: [{ name: "db", details: { rows: 1 }, metrics: {} }] }), {
    scope: "readiness",
    includeDetails: (value) => {
      seen.push(value);

      return value.headers.get("x-details") === "1";
    },
    headers: (value) => ({ "x-total": String(value.summary.total) }),
  });
  const wanted = request({ "x-details": "1" });
  const response = await route.GET(wanted);

  assert.equal(response.headers.get("x-total"), "1");
  assert.deepEqual((await response.json()).checks[0].details, { rows: 1 });
  assert.equal("details" in (await (await route.GET(request())).json()).checks[0], false);
  assert.equal(seen[0], wanted);
});

test("cache-control cannot be replaced", async () => {
  const headers = { "Cache-Control": "public", "x-team": "core" };

  for (const option of [headers, () => headers, new Headers(headers), Object.entries(headers)]) {
    const response = await createHealthRoute(stubManager(), { scope: "readiness", headers: option }).GET(request());

    assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
    assert.equal(response.headers.get("x-team"), "core");
  }

  assert.throws(
    () => createHealthRoute(stubManager(), { scope: "readiness", cache: "public" }),
    { name: "HEALTHCHECK_INVALID_CONFIG", message: /no-store/ }
  );
});

test("a service name in another script", async () => {
  const service = { name: "فروشگاه", instanceId: "ü1" };
  const routes = [
    createHealthRoute(stubManager({ service }), { scope: "readiness" }),
    createMetricsRoute(stubManager({ service }), metricsOptions),
  ];

  for (const route of routes) {
    const response = await route.GET(request());

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-health-service"), encodeURIComponent("فروشگاه"));
    assert.equal(response.headers.get("x-health-instance"), encodeURIComponent("ü1"));
  }
});

test("optional checks and the strict policy", async () => {
  const status = async (result, critical) => (await createHealthRoute(
    manager(check(() => ({ status: result }), { critical })),
    { scope: "readiness", httpStatus: STRICT_READINESS_HTTP_STATUS_POLICY }
  ).GET(request())).status;

  assert.equal(await status("unhealthy", false), 200);
  assert.equal(await status("degraded", true), 503);
  assert.equal(await status("unhealthy", true), 503);
});

test("budgetMs reaches the run", async () => {
  const stub = stubManager();

  await createHealthRoute(stub, { scope: "readiness", budgetMs: 800 }).GET(request());
  await createHealthRoute(stub, { scope: "readiness" }).GET(request());
  await createMetricsRoute(stub, { ...metricsOptions, budgetMs: 800 }).GET(request());
  assert.deepEqual(stub.calls, [
    ["readiness", { budgetMs: 800 }],
    ["readiness"],
    ["all", { profile: "monitoring", budgetMs: 800 }],
  ]);

  for (const budgetMs of [0, -1, Number.NaN, 2 ** 31]) {
    const invalid = { name: "HEALTHCHECK_INVALID_CONFIG", message: /budgetMs/ };

    assert.throws(() => createHealthRoute(stub, { scope: "readiness", budgetMs }), invalid);
    assert.throws(() => createMetricsRoute(stub, { ...metricsOptions, budgetMs }), invalid);
  }
});

test("a nested probe with a budget answers in time", async (t) => {
  const inner = createHealthRoute(
    manager(check(hang, { critical: false, timeoutMs: 1_000 })),
    { scope: "readiness", budgetMs: 100 }
  );
  const server = createServer(async (_, response) => {
    const answer = await inner.GET(request());

    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(await answer.text());
  }).listen(0, "127.0.0.1");

  t.after(() => server.close());
  await once(server, "listening");

  const outer = createHealthManager({
    service: { name: "outer" },
    checks: [httpCheck("inner", `http://127.0.0.1:${server.address().port}/`, { timeoutMs: 1_000 })],
  });

  assert.equal((await outer.run("readiness")).status, "ok");
});

test("a HEAD answer has the status and headers of GET and no body", async () => {
  const cases = [
    [200, {}, undefined],
    [503, { status: "unhealthy" }, undefined],
    [401, {}, { bearerToken: "abc" }],
  ];

  for (const [status, values, protect] of cases) {
    const route = createHealthRoute(stubManager(values), { scope: "readiness", protect });
    const [get, head] = [await route.GET(request()), await route.HEAD(request())];

    assert.equal(get.status, status);
    assert.notEqual(await get.text(), "");
    assert.equal(head.status, status);
    assert.deepEqual([...head.headers], [...get.headers]);
    assert.equal(head.headers.get("content-type"), JSON_TYPE);
    assert.equal(await head.text(), "");
  }
});

test("createMetricsRoute", async () => {
  const stub = stubManager({ status: "unhealthy", scope: "all" });
  const { GET, HEAD } = createMetricsRoute(stub, metricsOptions);
  const response = await GET(request());

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/plain");
  assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
  assert.equal(response.headers.get("x-health-status"), "unhealthy");
  assert.equal(await response.text(), "status unhealthy\n");
  assert.equal(await (await HEAD(request())).text(), "");

  await createMetricsRoute(stub, { ...metricsOptions, scope: "liveness" }).GET(request());
  assert.deepEqual(stub.calls, [
    ["all", { profile: "monitoring" }],
    ["all", { profile: "monitoring" }],
    ["liveness", { profile: "monitoring" }],
  ]);

  const guarded = createMetricsRoute(stub, { ...metricsOptions, protect: { bearerToken: "abc" } });
  assert.equal((await guarded.GET(request())).status, 401);
  assert.equal(stub.calls.length, 3);
});
