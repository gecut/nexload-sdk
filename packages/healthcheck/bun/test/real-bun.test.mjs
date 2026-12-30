import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const bun = (...args) => spawnSync("bun", args, { encoding: "utf8", timeout: 30_000 });

test("the package works on Bun", (t) => {
  const version = bun("--version");
  if (version.error?.code === "ENOENT") return t.skip("bun is not installed");
  assert.equal(version.status, 0, version.stderr);

  const result = bun(fileURLToPath(new URL("./support/real-bun.mjs", import.meta.url)));
  assert.equal(result.status, 0, result.stderr);
  const { info, uptimeSeconds, checks, unlimited } = JSON.parse(result.stdout);

  assert.equal(info.name, "bun");
  assert.equal(info.version, version.stdout.trim());
  assert.ok(uptimeSeconds > 0);
  assert.equal(checks.memory.status, "ok");
  assert.ok(checks.memory.metrics.rssBytes > 0);
  assert.equal(unlimited.constrainedBytes, null);
  assert.equal(unlimited.availableRatio, null);
  assert.equal(checks["bun.runtime"].status, "ok");
  assert.equal(typeof checks["bun.server.metrics"].metrics.pendingRequests, "number");
  assert.equal(typeof checks["bun.server.metrics"].metrics.pendingWebSockets, "number");
});
