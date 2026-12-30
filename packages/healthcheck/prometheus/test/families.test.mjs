import assert from "node:assert/strict";
import test from "node:test";

import { toOpenMetricsText, toPrometheusText } from "../dist/index.js";

const OBSERVED_AT = "2026-01-01T00:00:00.000Z";

const check = (name, status, durationMs, component) => ({
  name,
  component,
  scope: "all",
  status,
  critical: true,
  observedAt: OBSERVED_AT,
  durationMs,
  timedOut: false,
  attempt: 1,
  metrics: {}
});

const report = (overrides = {}) => ({
  schemaVersion: "2.0",
  service: { name: "w" },
  scope: "all",
  status: "ok",
  observedAt: OBSERVED_AT,
  durationMs: 5,
  runtime: { name: "node" },
  summary: { ok: 0, degraded: 0, unhealthy: 0, total: 0, criticalFailed: 0, nonCriticalFailed: 0 },
  checks: [],
  metrics: [],
  ...overrides
});

const lines = (text) => text.split("\n").filter(Boolean);

/** The lines that name a metric of the report, without the built-in families. */
const collected = (text) => lines(text).filter((line) => !/nexload_health_/.test(line) && line !== "# EOF");

const exported = (metrics, options) => collected(toPrometheusText(report({ metrics }), options));
const exportedOpen = (metrics, options) => collected(toOpenMetricsText(report({ metrics }), options));

const BASE = "scope=\"all\",service=\"w\"";

test("each family is one group with its type", () => {
  const input = report({
    status: "degraded",
    checks: [check("db", "ok", 2, "postgres"), check("mail", "degraded", 3)],
    metrics: [
      { name: "queue.depth", value: 3, type: "gauge", labels: { component: "a" }, description: " Jobs\n in the \"queue\" C:\\q. " },
      { name: "cache.hits_total", value: 7, type: "counter" },
      { name: "queue.depth", value: 9, type: "gauge", labels: { component: "b" } }
    ]
  });

  const samples = {
    status: [
      `nexload_health_status{${BASE},status="ok"} 0`,
      `nexload_health_status{${BASE},status="degraded"} 1`,
      `nexload_health_status{${BASE},status="unhealthy"} 0`
    ],
    checkStatus: [
      `nexload_health_check_status{check="db",component="postgres",${BASE},status="ok"} 1`,
      `nexload_health_check_status{check="db",component="postgres",${BASE},status="degraded"} 0`,
      `nexload_health_check_status{check="db",component="postgres",${BASE},status="unhealthy"} 0`,
      `nexload_health_check_status{check="mail",${BASE},status="ok"} 0`,
      `nexload_health_check_status{check="mail",${BASE},status="degraded"} 1`,
      `nexload_health_check_status{check="mail",${BASE},status="unhealthy"} 0`
    ],
    checkDuration: [
      `nexload_health_check_duration_milliseconds{check="db",component="postgres",${BASE}} 2`,
      `nexload_health_check_duration_milliseconds{check="mail",${BASE}} 3`
    ],
    runDuration: [`nexload_health_run_duration_milliseconds{${BASE}} 5`],
    queue: [
      `nexload_queue_depth{component="a",${BASE}} 3`,
      `nexload_queue_depth{component="b",${BASE}} 9`
    ],
    cache: [`nexload_cache_hits_total{${BASE}} 7`]
  };

  assert.equal(toPrometheusText(input), `${[
    "# TYPE nexload_health_status gauge",
    ...samples.status,
    "# TYPE nexload_health_check_status gauge",
    ...samples.checkStatus,
    "# TYPE nexload_health_check_duration_milliseconds gauge",
    ...samples.checkDuration,
    "# TYPE nexload_health_run_duration_milliseconds gauge",
    ...samples.runDuration,
    "# TYPE nexload_queue_depth gauge",
    ...samples.queue,
    "# TYPE nexload_cache_hits_total counter",
    ...samples.cache
  ].join("\n")}\n`);

  assert.equal(toPrometheusText(input, { includeDescriptions: true }), `${[
    "# HELP nexload_health_status Current aggregate health status.",
    "# TYPE nexload_health_status gauge",
    ...samples.status,
    "# HELP nexload_health_check_status Current status of a registered health check.",
    "# TYPE nexload_health_check_status gauge",
    ...samples.checkStatus,
    "# HELP nexload_health_check_duration_milliseconds Duration of a registered health check in milliseconds.",
    "# TYPE nexload_health_check_duration_milliseconds gauge",
    ...samples.checkDuration,
    "# HELP nexload_health_run_duration_milliseconds Duration of the health report run in milliseconds.",
    "# TYPE nexload_health_run_duration_milliseconds gauge",
    ...samples.runDuration,
    "# HELP nexload_queue_depth Jobs in the \"queue\" C:\\\\q.",
    "# TYPE nexload_queue_depth gauge",
    ...samples.queue,
    "# TYPE nexload_cache_hits_total counter",
    ...samples.cache
  ].join("\n")}\n`);

  assert.match(
    toOpenMetricsText(input, { includeDescriptions: true }),
    /^# HELP nexload_queue_depth Jobs in the \\"queue\\" C:\\\\q\.$/m
  );

  // The first description with text is the help of the family.
  assert.deepEqual(exported([
    { name: "jobs", value: 1, labels: { component: "a" }, description: " " },
    { name: "jobs", value: 2, labels: { component: "b" }, description: "Jobs." },
    { name: "jobs", value: 3, labels: { component: "c" }, description: "Other." }
  ], { includeDescriptions: true }).slice(0, 2), ["# HELP nexload_jobs Jobs.", "# TYPE nexload_jobs untyped"]);
});

test("samples that become equal are written once and counted", () => {
  const input = report({
    metrics: [
      { name: "queue.depth", value: 3, type: "gauge", labels: { queue: "a" } },
      { name: "queue.depth", value: 99, type: "gauge", labels: { queue: "b" } }
    ]
  });

  for (const serialize of [toPrometheusText, toOpenMetricsText]) {
    const text = serialize(input);

    assert.deepEqual(collected(text), [
      "# TYPE nexload_queue_depth gauge",
      `nexload_queue_depth{${BASE}} 3`
    ]);
    assert.match(text, /^# TYPE nexload_health_export_dropped_samples gauge$/m);
    assert.ok(lines(text).includes(`nexload_health_export_dropped_samples{${BASE}} 1`), text);

    const allowed = serialize(input, { allowedLabels: ["queue"] });

    assert.deepEqual(collected(allowed), [
      "# TYPE nexload_queue_depth gauge",
      `nexload_queue_depth{queue="a",${BASE}} 3`,
      `nexload_queue_depth{queue="b",${BASE}} 99`
    ]);
    assert.doesNotMatch(allowed, /dropped_samples/);
  }

  // Two names that are written alike are one family.
  assert.deepEqual(exported([
    { name: "queue.depth", value: 1, type: "gauge" },
    { name: "queue-depth", value: 2, type: "counter", labels: { component: "b" } }
  ]), [
    "# TYPE nexload_queue_depth gauge",
    `nexload_queue_depth{${BASE}} 1`,
    `nexload_queue_depth{component="b",${BASE}} 2`
  ]);
});

test("a collector metric cannot hide the number of dropped samples", () => {
  const text = toPrometheusText(report({
    metrics: [
      { name: "health.export.dropped_samples", value: 0, type: "gauge" },
      { name: "queue.depth", value: 3, type: "gauge" },
      { name: "queue.depth", value: 4, type: "gauge" }
    ]
  }));

  assert.deepEqual(lines(text).filter((line) => /dropped_samples/.test(line)), [
    "# TYPE nexload_health_export_dropped_samples gauge",
    `nexload_health_export_dropped_samples{${BASE}} 1`
  ]);
});

test("a default component stays on a check without one", () => {
  const text = toPrometheusText(report({ checks: [check("db", "ok", 2, "postgres"), check("mail", "ok", 3)] }), {
    defaultLabels: { component: "api" }
  });

  assert.ok(lines(text).includes("nexload_health_check_duration_milliseconds{check=\"db\",component=\"postgres\",scope=\"all\",service=\"w\"} 2"), text);
  assert.ok(lines(text).includes("nexload_health_check_duration_milliseconds{check=\"mail\",component=\"api\",scope=\"all\",service=\"w\"} 3"), text);
});

test("a label value that is not text does not stop the page", () => {
  assert.deepEqual(exported([{ name: "queue", value: 1, type: "gauge", labels: { shard: 0, component: null } }], {
    allowedLabels: ["shard"]
  }), [
    "# TYPE nexload_queue gauge",
    `nexload_queue{${BASE},shard="0"} 1`
  ]);
});

test("a prefix is a valid name", () => {
  const first = (prefix, metrics = []) => lines(toPrometheusText(report({ metrics }), { prefix }));

  assert.equal(first("my-app")[0], "# TYPE my_app_health_status gauge");
  assert.equal(first("9x")[0], "# TYPE _9x_health_status gauge");
  assert.equal(first("")[0], "# TYPE health_status gauge");
  assert.equal(first("shopAPI")[0], "# TYPE shopAPI_health_status gauge");
  assert.equal(first("", [{ name: "5xx.count", value: 1 }]).at(-1), `_5xx_count{${BASE}} 1`);
});

test("values and labels", () => {
  const values = exported([
    { name: "nothing", value: null },
    { name: "nan", value: Number.NaN },
    { name: "infinite", value: Number.POSITIVE_INFINITY },
    { name: "yes", value: true },
    { name: "no", value: false },
    { name: "text", value: "v1" }
  ]);

  assert.deepEqual(values, [
    "# TYPE nexload_yes untyped",
    `nexload_yes{${BASE}} 1`,
    "# TYPE nexload_no untyped",
    `nexload_no{${BASE}} 0`,
    "# TYPE nexload_text untyped",
    `nexload_text{${BASE}} 1`
  ]);

  const [, labelled] = exported([{
    name: "queue",
    value: 1,
    labels: { "component": "a\\b\"c\nd", "dependency": "", "request_id": "r-1", "queue-name": "q", "9th": "n" }
  }], { allowedLabels: ["queue-name", "9th"] });

  assert.equal(labelled, `nexload_queue{_9th="n",component="a\\\\b\\"c\\nd",queue_name="q",${BASE}} 1`);

  // Two allowed labels that are written alike are one label.
  const [, merged] = exported([{ name: "queue", value: 1, labels: { "queue-name": "a", "queue.name": "b" } }], {
    allowedLabels: ["queue-name", "queue.name"]
  });

  assert.equal(merged, `nexload_queue{queue_name="b",${BASE}} 1`);
});

test("prometheus types", () => {
  const types = exported([
    { name: "a_total", value: 1, type: "counter" },
    { name: "b", value: 1, type: "gauge" },
    { name: "c_info", value: 1, type: "info" },
    { name: "d", value: 1, type: "histogram" },
    { name: "e", value: 1 }
  ]).filter((line) => line.startsWith("#"));

  assert.deepEqual(types, [
    "# TYPE nexload_a_total counter",
    "# TYPE nexload_b gauge",
    "# TYPE nexload_c_info gauge",
    "# TYPE nexload_d untyped",
    "# TYPE nexload_e untyped"
  ]);
});

test("openmetrics", () => {
  const metrics = [
    { name: "process.cpu.user_seconds_total", value: 2, type: "counter" },
    { name: "restarts", value: 4, type: "counter" },
    { name: "runtime.info", value: 1, type: "info", labels: { runtime: "node" } },
    { name: "build", value: "abc", type: "info" },
    { name: "latency", value: 1, type: "histogram" },
    { name: "plain", value: 1 }
  ];

  assert.deepEqual(exportedOpen(metrics), [
    "# TYPE nexload_process_cpu_user_seconds counter",
    `nexload_process_cpu_user_seconds_total{${BASE}} 2`,
    "# TYPE nexload_restarts unknown",
    `nexload_restarts{${BASE}} 4`,
    "# TYPE nexload_runtime info",
    `nexload_runtime_info{runtime="node",${BASE}} 1`,
    "# TYPE nexload_build unknown",
    `nexload_build{${BASE}} 1`,
    "# TYPE nexload_latency unknown",
    `nexload_latency{${BASE}} 1`,
    "# TYPE nexload_plain unknown",
    `nexload_plain{${BASE}} 1`
  ]);

  const text = toOpenMetricsText(report({ metrics }));

  assert.ok(text.endsWith("1\n# EOF\n"));
  assert.equal(text.match(/# EOF/g).length, 1);
});

test("openmetrics gives no two families the same name", () => {
  const types = (metrics) => exportedOpen(metrics).filter((line) => line.startsWith("#"));
  const jobs = { name: "jobs", value: 1, type: "gauge" };
  const jobsTotal = { name: "jobs_total", value: 1, type: "counter" };
  const unknownTotal = "# TYPE nexload_jobs_total unknown";

  assert.deepEqual(types([jobs, jobsTotal]), ["# TYPE nexload_jobs gauge", unknownTotal]);
  assert.deepEqual(types([jobsTotal, jobs]), [unknownTotal, "# TYPE nexload_jobs gauge"]);
  assert.deepEqual(types([jobsTotal, { name: "jobs_info", value: 1, type: "info" }]), [
    "# TYPE nexload_jobs counter",
    "# TYPE nexload_jobs_info unknown"
  ]);
  // A counter family also owns the name with `_created`.
  assert.deepEqual(types([jobsTotal, { name: "jobs_created", value: 1, type: "gauge" }]), [
    unknownTotal,
    "# TYPE nexload_jobs_created gauge"
  ]);
});

test("openmetrics prints a counter or info with a value it does not allow as unknown", () => {
  const types = exportedOpen([
    { name: "delta_total", value: -1, type: "counter" },
    { name: "level_info", value: 5, type: "info" }
  ]).filter((line) => line.startsWith("#"));

  assert.deepEqual(types, ["# TYPE nexload_delta_total unknown", "# TYPE nexload_level_info unknown"]);
});
