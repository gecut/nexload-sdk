import assert from "node:assert/strict";
import test from "node:test";
import {
  createHealthManager,
  defineHealthCheck,
  defineMetricCollector,
  STRICT_READINESS_HTTP_STATUS_POLICY
} from "@nexload-sdk/healthcheck";
import { createHealthRoute } from "@nexload-sdk/healthcheck/http";
import {
  createNextHealthRoute,
  createNextMetricsRoute
} from "../dist/index.js";

test("health route sets headers and supports HEAD", async () => {
  const manager = createHealthManager({
    service: { name: "web" },
    checks: [
      defineHealthCheck({
        name: "ok",
        scopes: ["readiness"],
        run: () => ({ status: "ok" })
      })
    ]
  });
  const route = createNextHealthRoute(manager, { scope: "readiness", format: "json" });
  const response = await route.GET(new Request("https://example.com/api/health"));
  const head = await route.HEAD(new Request("https://example.com/api/health"));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
  assert.equal(response.headers.get("x-health-status"), "ok");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("protected metrics route rejects unauthorized requests", async () => {
  const manager = createHealthManager({ service: { name: "web" } });
  const route = createNextMetricsRoute(manager, {
    format: "prometheus",
    protect: { bearerToken: "secret" }
  });
  const response = await route.GET(new Request("https://example.com/api/metrics"));

  assert.equal(response.status, 401);
});

test("route protection rejects empty or incomplete configuration", () => {
  const manager = createHealthManager({ service: { name: "web" } });

  assert.throws(
    () => createNextHealthRoute(manager, { scope: "diagnostics", protect: {} }),
    /protection/i
  );
  assert.throws(
    () => createNextHealthRoute(manager, { scope: "diagnostics", protect: { bearerToken: "" } }),
    /bearer/i
  );
  assert.throws(
    () => createNextHealthRoute(manager, { scope: "diagnostics", protect: { allowCidrs: ["10.0.0.0/8"] } }),
    /trustProxy/i
  );
  assert.throws(
    () => createNextHealthRoute(manager, { scope: "diagnostics", protect: { allowCidrs: ["not-a-cidr"], trustProxy: true } }),
    /CIDR/i
  );
});

test("IP protection denies requests without a trusted proxy address", async () => {
  const manager = createHealthManager({ service: { name: "web" } });
  const route = createNextHealthRoute(manager, {
    scope: "diagnostics",
    protect: { allowCidrs: ["10.0.0.0/8"], trustProxy: true }
  });

  const response = await route.GET(new Request("https://example.com/api/diagnostics"));
  assert.equal(response.status, 401);
});

const forwardedRequest = (xff) => new Request("https://example.com/api/diagnostics", {
  headers: { "x-forwarded-for": xff }
});

test("a spoofed first entry does not pass the allow-list", async () => {
  const manager = createHealthManager({ service: { name: "web" } });
  const route = createNextHealthRoute(manager, {
    scope: "diagnostics",
    protect: { allowCidrs: ["10.0.0.0/8"], trustProxy: true }
  });

  const response = await route.GET(forwardedRequest("10.0.0.1, 203.0.113.9"));
  assert.equal(response.status, 401);
});

test("the address appended by the proxy is used", async () => {
  const manager = createHealthManager({ service: { name: "web" } });
  const route = createNextHealthRoute(manager, {
    scope: "diagnostics",
    protect: { allowCidrs: ["10.0.0.0/8"], trustProxy: true }
  });

  const response = await route.GET(forwardedRequest("203.0.113.9, 10.0.0.7"));
  assert.notEqual(response.status, 401);
});

test("trustedProxyHops: 2 selects the second entry from the right", async () => {
  const manager = createHealthManager({ service: { name: "web" } });
  const route = createNextHealthRoute(manager, {
    scope: "diagnostics",
    protect: { allowCidrs: ["10.0.0.0/8"], trustProxy: true, trustedProxyHops: 2 }
  });

  const allowed = await route.GET(forwardedRequest("10.0.0.7, 198.51.100.1"));
  const denied = await route.GET(forwardedRequest("198.51.100.1"));

  assert.notEqual(allowed.status, 401);
  assert.equal(denied.status, 401);
});

test("invalid trustedProxyHops is rejected at creation", () => {
  const manager = createHealthManager({ service: { name: "web" } });

  for (const trustedProxyHops of [0, 1.5, -1]) {
    assert.throws(
      () => createNextHealthRoute(manager, {
        scope: "diagnostics",
        protect: { allowCidrs: ["10.0.0.0/8"], trustProxy: true, trustedProxyHops }
      }),
      /trustedProxyHops/
    );
  }
});

test("strict readiness maps degraded reports to 503", async () => {
  const manager = createHealthManager({
    service: { name: "web" },
    checks: [{
      name: "required",
      scopes: ["readiness"],
      critical: true,
      run: () => ({ status: "degraded" })
    }]
  });
  const route = createNextHealthRoute(manager, {
    scope: "readiness",
    httpStatus: STRICT_READINESS_HTTP_STATUS_POLICY
  });

  const response = await route.GET(new Request("https://example.com/api/health"));
  assert.equal(response.status, 503);
});

test("the health route is the one of the core", () => {
  assert.equal(createNextHealthRoute, createHealthRoute);
});

test("metrics formats", async () => {
  const manager = createHealthManager({
    service: { name: "web" },
    checks: [
      defineHealthCheck({
        name: "db",
        scopes: ["diagnostics"],
        run: () => ({ status: "ok", details: { rows: 1 } })
      })
    ]
  });
  const request = new Request("https://example.com/api/metrics");
  const call = async (options) => {
    const route = createNextMetricsRoute(manager, options);
    const response = await route.GET(request);
    const head = await route.HEAD(request);

    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-type"), response.headers.get("content-type"));
    assert.equal(await head.text(), "");

    return { type: response.headers.get("content-type"), text: await response.text() };
  };

  const labelled = { prefix: "shop", defaultLabels: { version: "1.2.3" } };
  const prometheus = await call({ format: "prometheus", ...labelled });
  assert.equal(prometheus.type, "text/plain; version=0.0.4; charset=utf-8");
  assert.match(prometheus.text, /^shop_.*version="1\.2\.3"/m);

  const openMetrics = await call({ format: "openmetrics", ...labelled });
  assert.equal(openMetrics.type, "application/openmetrics-text; version=1.0.0; charset=utf-8");
  assert.match(openMetrics.text, /^shop_.*version="1\.2\.3"/m);
  assert.match(openMetrics.text, /# EOF\n$/);

  const json = await call({ format: "json", budgetMs: 800 });
  const { scope, checks: [db] } = JSON.parse(json.text);
  assert.equal(json.type, "application/json; charset=utf-8");
  assert.equal(scope, "all");
  assert.equal(db.name, "db");
  assert.equal("details" in db, false);
});

test("scope and budgetMs reach the run", async () => {
  const report = await createHealthManager({ service: { name: "web" } }).run("diagnostics");
  const runs = [];
  const manager = { run: async (...args) => { runs.push(args); return report; } };
  const request = new Request("https://example.com/api/metrics");

  await createNextMetricsRoute(manager, { format: "json", scope: "diagnostics", budgetMs: 800 }).GET(request);
  await createNextMetricsRoute(manager, { format: "json" }).GET(request);

  assert.deepEqual(runs, [
    ["diagnostics", { profile: "monitoring", budgetMs: 800 }],
    ["all", { profile: "monitoring" }]
  ]);
});

test("allowedLabels and includeDescriptions reach the text", async () => {
  const manager = createHealthManager({
    service: { name: "web" },
    collectors: [
      defineMetricCollector({
        name: "queue",
        collect: () => ({
          metrics: ["a", "b"].map((queue, index) => ({
            name: "queue.depth",
            value: index,
            type: "gauge",
            labels: { queue },
            description: "Waiting jobs."
          }))
        })
      })
    ]
  });

  for (const format of ["prometheus", "openmetrics"]) {
    const route = createNextMetricsRoute(manager, { format, allowedLabels: ["queue"], includeDescriptions: true });
    const response = await route.GET(new Request("https://example.com/api/metrics"));
    const text = await response.text();

    assert.match(text, /^# HELP nexload_queue_depth Waiting jobs\.\n# TYPE nexload_queue_depth gauge$/m);
    assert.match(text, /^nexload_queue_depth\{queue="a",.*\} 0\nnexload_queue_depth\{queue="b",.*\} 1$/m);
  }
});
