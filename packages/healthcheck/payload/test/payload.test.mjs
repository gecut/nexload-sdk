import assert from "node:assert/strict";
import test from "node:test";

import { createHealthManager } from "@nexload-sdk/healthcheck";
import { payloadHealthCheck } from "../dist/index.js";

test("runs a small deterministic readiness query", async () => {
  let received;
  const payload = {
    async find(options) {
      received = options;
      return { totalDocs: 1, docs: [{}] };
    }
  };
  const manager = createHealthManager({
    service: { name: "cms" },
    checks: [payloadHealthCheck(payload, { collection: "users" })]
  });

  const report = await manager.run("readiness");
  assert.equal(report.status, "ok");
  assert.deepEqual(received, { collection: "users", limit: 1, depth: 0, where: undefined, pagination: false });
});

test("fails readiness when the expected document count is not met", async () => {
  const payload = { find: async () => ({ totalDocs: 0, docs: [] }) };
  const manager = createHealthManager({
    service: { name: "cms" },
    checks: [payloadHealthCheck(payload, { collection: "settings", expectedMinDocuments: 1 })]
  });

  const report = await manager.run("readiness");
  assert.equal(report.status, "unhealthy");
  assert.equal(report.checks[0].error.code, "PAYLOAD_QUERY_FAILED");
});

test("normalizes Payload query failures", async () => {
  const payload = { find: async () => { throw new Error("database url secret"); } };
  const manager = createHealthManager({
    service: { name: "cms" },
    checks: [payloadHealthCheck(payload, { collection: "users" })]
  });

  const report = await manager.run("readiness");
  assert.equal(report.checks[0].error.code, "PAYLOAD_QUERY_FAILED");
  assert.equal(report.checks[0].error.message, "Payload query failed.");
});

test("delegates query timeout normalization to the manager", async () => {
  const payload = { find: async () => new Promise(() => {}) };
  const manager = createHealthManager({
    service: { name: "cms" },
    checks: [payloadHealthCheck(payload, { collection: "users", timeoutMs: 5 })]
  });

  const report = await manager.run("readiness");
  assert.equal(report.status, "unhealthy");
  assert.equal(report.checks[0].timedOut, true);
  assert.equal(report.checks[0].error.code, "CHECK_TIMEOUT");
});

/** A Payload whose `find` keeps its arguments and gives this result. */
function payloadWith(result) {
  const calls = [];

  return { calls, find: async (args) => {
    calls.push(args);

    return result;
  } };
}

const manager = (...checks) => createHealthManager({ service: { name: "cms" }, checks });

async function probe(payload, options, scope = "readiness") {
  const report = await manager(payloadHealthCheck(payload, { collection: "users", ...options })).run(scope);

  return { ...report.checks[0], report };
}

test("without a minimum no count is made", async () => {
  // Without pagination Payload gives the length of the page as totalDocs.
  const payload = payloadWith({ totalDocs: 1, docs: [{}] });
  const result = await probe(payload);
  assert.equal(payload.calls[0].pagination, false);
  assert.equal(result.status, "ok");
  assert.equal(result.metrics.totalDocs, null);
  assert.equal(result.metrics.up, true);
});

test("with a minimum the count is read", async () => {
  const payload = payloadWith({ totalDocs: 3, docs: [{}] });

  for (const [expectedMinDocuments, status] of [[0, "ok"], [2, "ok"], [3, "ok"], [4, "unhealthy"]]) {
    const result = await probe(payload, { expectedMinDocuments });
    assert.equal(result.status, status, `minimum ${expectedMinDocuments}`);
    assert.equal(result.metrics.totalDocs, 3);
  }

  assert.equal(payload.calls.length, 4);
  assert.ok(payload.calls.every((args) => !("pagination" in args)));
});

test("a missing count does not meet a minimum", async () => {
  for (const answer of [{ docs: [] }, { totalDocs: "3" }, null]) {
    const result = await probe(payloadWith(answer), { expectedMinDocuments: 0 });
    assert.equal(result.status, "unhealthy");
    assert.equal(result.metrics.totalDocs, null);
    assert.equal(result.error.code, "PAYLOAD_QUERY_FAILED");
  }
});

test("the options reach the query", async () => {
  const payload = payloadWith({ docs: [] });
  const where = { active: { equals: true } };
  const options = { limit: 5, depth: 2, where, scopes: ["startup"] };
  assert.equal((await probe(payload, options, "startup")).status, "ok");
  assert.deepEqual(payload.calls, [{ collection: "users", limit: 5, depth: 2, where, pagination: false }]);
  assert.equal((await probe(payload, options, "readiness")).report.checks.length, 0);
});

test("one manager checks two collections under two names", async () => {
  const payload = payloadWith({ docs: [] });
  const report = await manager(
    payloadHealthCheck(payload, { name: "payload.users", collection: "users" }),
    payloadHealthCheck(payload, { name: "payload.pages", collection: "pages" })
  ).run("readiness");
  assert.deepEqual(report.checks.map(({ name }) => name), ["payload.pages", "payload.users"]);
  assert.deepEqual(payload.calls.map(({ collection }) => collection).sort(), ["pages", "users"]);
});

test("the critical option decides what a failure means", async () => {
  const payload = { find: () => Promise.reject(new Error("down")) };
  const cases = [
    [undefined, "readiness", "unhealthy"],
    [undefined, "diagnostics", "degraded"],
    [false, "readiness", "degraded"],
    [{ diagnostics: true }, "diagnostics", "unhealthy"],
  ];

  for (const [critical, scope, status] of cases) {
    const { report } = await probe(payload, { critical, scopes: ["readiness", "diagnostics"] }, scope);
    assert.equal(report.status, status, `${JSON.stringify(critical)} in ${scope}`);
  }
});

test("20 probes of a stuck database run one query", async () => {
  let calls = 0;
  const health = manager(payloadHealthCheck({
    find() {
      calls += 1;

      return new Promise(() => {});
    },
  }, { collection: "users", timeoutMs: 20 }));

  for (let run = 0; run < 20; run += 1) {
    const { checks: [result] } = await health.run("readiness");
    assert.equal(result.error.code, "CHECK_TIMEOUT");
  }

  assert.equal(calls, 1);
});
