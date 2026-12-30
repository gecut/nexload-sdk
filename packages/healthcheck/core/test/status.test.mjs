import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_HTTP_STATUS_POLICY,
  reportToHttpStatus,
  STRICT_READINESS_HTTP_STATUS_POLICY,
  statusToHttpStatus
} from "../dist/index.js";
import { check, manager } from "./support/helpers.mjs";

const failing = (options) => check(() => ({ status: "unhealthy" }), options);

test("scope all takes a check as critical when one of its scopes does", async () => {
  const cases = [
    [{ critical: { readiness: true, diagnostics: false }, scopes: ["readiness", "diagnostics"] }, "unhealthy"],
    [{ critical: { readiness: true }, scopes: ["diagnostics"] }, "degraded"],
    [{ critical: { diagnostics: true }, scopes: ["diagnostics"] }, "unhealthy"],
    [{ scopes: ["readiness"] }, "unhealthy"],
    [{ scopes: ["liveness", "startup"] }, "unhealthy"],
    [{ scopes: ["diagnostics"] }, "degraded"],
    [{ critical: false, scopes: ["readiness"] }, "degraded"],
    [{ critical: true, scopes: ["diagnostics"] }, "unhealthy"],
    // Without a list a check runs in every scope, readiness included.
    [{ scopes: undefined }, "unhealthy"],
  ];

  for (const [options, expected] of cases) {
    const report = await manager(failing(options)).run("all");
    assert.equal(report.status, expected, JSON.stringify(options));
    assert.equal(report.checks[0].critical, expected === "unhealthy", JSON.stringify(options));
  }
});

test("criticality per scope", async () => {
  const defaults = { liveness: false, readiness: true, startup: true, diagnostics: false };
  const scopes = Object.keys(defaults);
  const criticalIn = async (critical) => {
    const health = manager(failing({ critical, scopes }));
    const result = {};

    for (const scope of scopes) result[scope] = (await health.run(scope)).checks[0].critical;

    return result;
  };

  assert.deepEqual(await criticalIn(undefined), defaults);
  assert.deepEqual(await criticalIn({}), defaults);
  assert.deepEqual(await criticalIn({ readiness: false, liveness: true }), {
    ...defaults,
    readiness: false,
    liveness: true,
  });
  assert.deepEqual(await criticalIn(true), { liveness: true, readiness: true, startup: true, diagnostics: true });
  assert.deepEqual(await criticalIn(false), { liveness: false, readiness: false, startup: false, diagnostics: false });
});

const runReadiness = (...states) => manager(states.map(([critical, status], index) => check(
  () => ({ status }), { name: `check-${index}`, critical }
))).run("readiness");

const optionalDown = [false, "unhealthy"];
const criticalSlow = [true, "degraded"];
const criticalDown = [true, "unhealthy"];
const healthy = [true, "ok"];

test("the default policy", async () => {
  assert.deepEqual(DEFAULT_HTTP_STATUS_POLICY, { ok: 200, degraded: 200, unhealthy: 503 });
  assert.equal(reportToHttpStatus(await runReadiness(healthy)), 200);
  assert.equal(reportToHttpStatus(await runReadiness(healthy, optionalDown)), 200);
  assert.equal(reportToHttpStatus(await runReadiness(healthy, criticalSlow)), 200);
  assert.equal(reportToHttpStatus(await runReadiness(healthy, criticalDown)), 503);
});

test("a failed optional check keeps strict readiness at 200", async () => {
  const strict = async (...states) => reportToHttpStatus(
    await runReadiness(...states), STRICT_READINESS_HTTP_STATUS_POLICY
  );

  assert.equal(await strict(healthy), 200);
  assert.equal(await strict(healthy, optionalDown), 200);
  assert.equal(await strict(healthy, [false, "degraded"]), 200);
  assert.equal(await strict(criticalSlow), 503);
  assert.equal(await strict(criticalSlow, optionalDown), 503);
  assert.equal(await strict(criticalDown), 503);
  assert.equal(await strict(criticalDown, optionalDown), 503);
});

test("a policy without nonCritical treats every degraded report alike", async () => {
  const policy = { ok: 200, degraded: 429, unhealthy: 503 };

  assert.equal(reportToHttpStatus(await runReadiness(healthy, optionalDown), policy), 429);
  assert.equal(reportToHttpStatus(await runReadiness(criticalSlow), policy), 429);
});

test("a status alone is mapped without the criticality of its checks", () => {
  assert.equal(statusToHttpStatus("degraded", STRICT_READINESS_HTTP_STATUS_POLICY), 503);
  assert.equal(statusToHttpStatus("degraded"), 200);
});
