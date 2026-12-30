import assert from "node:assert/strict";
import test from "node:test";
import { defineMetricCollector } from "../dist/index.js";
import { hang, manager } from "./support/helpers.mjs";

const LIMIT = { timeout: 2_000 };

const collector = (name, collect, options = {}) => defineMetricCollector({ name, collect, ...options });
const metric = (report, name) => report.metrics.find((item) => item.name === name);

test("a collector that hangs ends at its timeout", LIMIT, async () => {
  const own = manager([], { collectors: [collector("stuck", hang, { timeoutMs: 20 })] });
  const report = await own.run("diagnostics");
  assert.deepEqual(metric(report, "collector.stuck.up"), {
    name: "collector.stuck.up",
    value: 0,
    unit: "state",
    type: "gauge",
    labels: { collector: "stuck" },
  });

  const byRun = manager([], { collectors: [collector("stuck", hang)], defaults: { timeoutMs: 60_000 } });
  assert.equal(metric(await byRun.run("diagnostics", { timeoutMs: 20 }), "collector.stuck.up").value, 0);
});

test("a collector whose resources cannot be read counts as one that threw", LIMIT, async () => {
  const health = manager([], {
    collectors: [collector("broken", () => ({ metrics: [], resources: { get queue() { throw new Error("boom"); } } }))],
  });
  const report = await health.run("diagnostics");

  assert.equal(metric(report, "collector.broken.up").value, 0);
  assert.equal(report.resources, undefined);
});

test("a collector that throws gives up 0 and the others still report", LIMIT, async () => {
  const health = manager([], {
    collectors: [
      collector("broken", () => { throw new Error("boom"); }),
      collector("rejected", async () => { throw new Error("boom"); }),
      collector("empty", () => undefined),
      collector("fine", () => ({ metrics: [{ name: "queue.size", value: 3 }] })),
    ],
  });
  const report = await health.run("diagnostics");

  for (const name of ["broken", "rejected", "empty"]) {
    assert.equal(metric(report, `collector.${name}.up`).value, 0);
  }

  assert.equal(metric(report, "queue.size").value, 3);
  assert.equal(report.metrics.length, 4);
  assert.equal(report.resources, undefined);
});

test("runs at the same time share one collection", LIMIT, async () => {
  let calls = 0;
  const health = manager([], {
    collectors: [collector("shared", async () => {
      calls += 1;

      return { metrics: [{ name: "calls", value: calls }] };
    })],
  });
  const reports = await Promise.all(Array.from({ length: 20 }, () => health.run("diagnostics")));

  assert.equal(calls, 1);
  assert.deepEqual(reports.map((report) => metric(report, "calls").value), Array.from({ length: 20 }, () => 1));
});

test("callers that share a collection can edit their own metrics", LIMIT, async () => {
  const health = manager([], {
    collectors: [collector("shared", async () => ({ metrics: [{ name: "size", value: 1 }], resources: { host: "a" } }))],
  });
  const [first, second] = await Promise.all([health.run("diagnostics"), health.run("diagnostics")]);
  metric(first, "size").value = 2;
  first.resources.host = "b";

  assert.deepEqual(metric(second, "size"), { name: "size", value: 1 });
  assert.deepEqual(second.resources, { host: "a" });
});

test("collectors follow their scopes and merge their resources", LIMIT, async () => {
  const seen = [];
  const collect = (name) => (ctx) => {
    seen.push(`${name}:${ctx.scope}:${ctx.profile}`);

    return { metrics: [{ name, value: 1 }], resources: { [name]: true } };
  };
  const health = manager([], {
    collectors: [
      collector("diagnostics", collect("diagnostics"), { scopes: ["diagnostics"] }),
      collector("readiness", collect("readiness"), { scopes: ["readiness"] }),
      collector("every", collect("every")),
    ],
  });

  const report = await health.run("diagnostics", { profile: "full" });
  assert.deepEqual(seen.toSorted(), ["diagnostics:diagnostics:full", "every:diagnostics:full"]);
  assert.deepEqual(report.resources, { diagnostics: true, every: true });
  assert.deepEqual((await health.run("all")).resources, { diagnostics: true, readiness: true, every: true });
});
