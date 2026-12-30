import assert from "node:assert/strict";
import { test } from "node:test";

import { shutdownCheck } from "../dist/index.js";
import { fakeRuntime, manager } from "./support/helpers.mjs";

/** A runtime that knows signals and keeps every registration. */
function signalRuntime() {
  const registrations = [];
  const runtime = {
    ...fakeRuntime().runtime,
    onShutdown(signals, callback) {
      const registration = { signals, callback, disposed: 0 };
      registrations.push(registration);

      return () => { registration.disposed += 1; };
    },
  };

  return { runtime, registrations };
}

test("a manager listens to no signal by default", () => {
  const { runtime, registrations } = signalRuntime();

  manager([], { runtime });
  manager([], { runtime, shutdownSignals: [] });

  assert.equal(registrations.length, 0);
});

test("shutdownSignals marks the manager as shutting down", async () => {
  const { runtime, registrations } = signalRuntime();
  const health = manager(shutdownCheck(), { runtime, shutdownSignals: ["SIGTERM"] });

  assert.deepEqual(registrations.map(({ signals }) => signals), [["SIGTERM"]]);
  assert.equal(health.isShuttingDown(), false);
  assert.equal((await health.run("readiness")).status, "ok");

  registrations[0].callback("SIGTERM");

  const report = await health.run("readiness");
  assert.equal(health.isShuttingDown(), true);
  assert.equal(report.status, "unhealthy");
  assert.equal(report.checks[0].details.reason, "SIGTERM");
});

test("dispose ends the tracking", () => {
  const { runtime, registrations } = signalRuntime();
  const health = manager([], { runtime, shutdownSignals: ["SIGTERM"] });

  assert.equal(registrations[0].disposed, 0);
  health.dispose();
  health.dispose();
  assert.equal(registrations[0].disposed, 1);
});

test("signals without an adapter that knows them are refused", () => {
  const expected = { name: "HEALTHCHECK_INVALID_CONFIG", message: /shutdownSignals.*setShutdownState/ };

  assert.throws(() => manager([], { shutdownSignals: ["SIGTERM"] }), expected);
  assert.throws(() => manager([], { runtime: "auto", shutdownSignals: ["SIGTERM"] }), expected);
  assert.throws(() => manager([], { runtime: fakeRuntime().runtime, shutdownSignals: ["SIGTERM"] }), expected);
  assert.doesNotThrow(() => manager([], { shutdownSignals: [] }));
});
