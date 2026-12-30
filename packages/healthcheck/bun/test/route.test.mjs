import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as http from "@nexload-sdk/healthcheck/http";
import { createHealthRoute, createMetricsRoute } from "../dist/index.js";

const bun = (...args) => spawnSync("bun", args, { encoding: "utf8", timeout: 30_000 });

test("the Bun package has the routes of the core", () => {
  assert.equal(createHealthRoute, http.createHealthRoute);
  assert.equal(createMetricsRoute, http.createMetricsRoute);
});

test("Bun.serve serves the routes", (t) => {
  if (bun("--version").error?.code === "ENOENT") return t.skip("bun is not installed");

  const result = bun(fileURLToPath(new URL("./support/real-bun.mjs", import.meta.url)));
  assert.equal(result.status, 0, result.stderr);
  const { get, head, refused, metrics } = JSON.parse(result.stdout).routes;

  assert.equal(get.status, 200);
  assert.equal(get.health, "ok");
  assert.equal(JSON.parse(get.body).scope, "readiness");
  assert.deepEqual(head, { status: 200, health: "ok", body: "" });
  assert.equal(refused.status, 401);
  assert.deepEqual(metrics, { status: 200, health: "ok", body: "status ok\n" });
});
