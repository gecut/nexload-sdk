import assert from "node:assert/strict";
import test from "node:test";
import { createHealthManager, defineMetricCollector } from "../dist/index.js";
import { check, deferred, manager, until } from "./support/helpers.mjs";

const ok = () => ({ status: "ok" });
const collector = (name) => defineMetricCollector({
  name,
  collect: () => ({ metrics: [{ name: `${name}.value`, value: 1 }] }),
});
const refused = (...parts) => (error) => {
  assert.equal(error.name, "HEALTHCHECK_INVALID_CONFIG");
  for (const part of parts) assert.ok(error.message.includes(part), error.message);

  return true;
};

test("two checks with one name are refused", async () => {
  const first = check(ok, { name: "database" });
  const second = check(() => ({ status: "unhealthy" }), { name: "database" });

  assert.throws(() => manager([first, second]), refused("database"));

  const health = manager(first);
  assert.throws(() => health.register(second), refused("database"));

  // The refused check did not take the place of the first one.
  const report = await health.run("readiness");
  assert.equal(report.status, "ok");
  assert.equal(report.summary.total, 1);
});

test("two collectors with one name are refused", async () => {
  assert.throws(
    () => manager([], { collectors: [collector("queue"), collector("queue")] }),
    refused("queue")
  );

  const health = manager([], { collectors: [collector("queue")] });
  assert.throws(() => health.registerCollector(collector("queue")), refused("queue"));
  assert.equal((await health.run("diagnostics")).metrics.length, 1);
});

test("a check and a collector may have the same name", async () => {
  const health = manager(check(ok, { name: "queue" }), { collectors: [collector("queue")] });
  const report = await health.run("readiness");

  assert.equal(report.checks.length, 1);
  assert.equal(report.metrics.length, 1);
});

test("the refusal of a name tells that unregister removes the check and the collector", () => {
  const health = manager(check(() => ({ status: "ok" }), { name: "queue" }));

  assert.throws(
    () => health.register(check(() => ({ status: "ok" }), { name: "queue" })),
    /unregister\("queue"\) first, which removes the check and the collector of that name/,
  );
});

test("a name is free again after unregister", async () => {
  const health = manager(check(ok, { name: "queue" }), { collectors: [collector("queue")] });

  assert.equal(health.unregister("unknown"), false);
  assert.equal(health.unregister("queue"), true);
  assert.equal(health.unregister("queue"), false);

  const empty = await health.run("readiness");
  assert.equal(empty.checks.length, 0);
  assert.equal(empty.metrics.length, 0);

  health
    .register(check(() => ({ status: "unhealthy" }), { name: "queue" }))
    .registerCollector(collector("queue"));

  const report = await health.run("readiness");
  assert.equal(report.status, "unhealthy");
  assert.equal(report.metrics.length, 1);

  // A name that only a collector has.
  health.registerCollector(collector("cache"));
  assert.equal(health.unregister("cache"), true);
  assert.equal((await health.run("readiness")).metrics.length, 1);
});

test("a concurrency that starts nothing is refused", async () => {
  const create = (concurrency) => createHealthManager({
    service: { name: "test" },
    defaults: { concurrency },
    checks: [check(() => ({ status: "unhealthy" }))],
  });

  for (const concurrency of [0, Number.NaN, -1, 1.5]) {
    assert.throws(() => create(concurrency), refused("defaults.concurrency", String(concurrency)));
  }

  for (const concurrency of [undefined, 1]) {
    assert.equal((await create(concurrency).run("readiness")).status, "unhealthy");
  }
});

test("no more checks run at once than the limit", async () => {
  const gates = [];
  let running = 0;
  let highest = 0;
  const health = manager(Array.from({ length: 6 }, (_, index) => check(async () => {
    const gate = deferred();
    running += 1;
    highest = Math.max(highest, running);
    gates.push(gate);
    await gate.promise;
    running -= 1;

    return { status: "ok" };
  }, { name: `check-${index}` })), { defaults: { concurrency: 2 } });
  const pending = health.run("readiness");

  for (let index = 0; index < 6; index += 1) {
    // The limit is used in full while enough checks wait.
    await until(() => gates.length >= Math.min(index + 2, 6), `check ${index} started`);
    gates[index].resolve();
  }

  assert.equal((await pending).summary.ok, 6);
  assert.equal(highest, 2);
});
