import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const script = fileURLToPath(new URL("../process/server.mjs", import.meta.url));
const hasBun = spawnSync("bun", ["--version"]).status === 0;

for (const runtime of ["node", "bun"]) {
  test(`a payment server takes a payment and lets the ${runtime} process exit`, { skip: runtime === "bun" && !hasBun && "bun is not installed" }, async () => {
    const command = runtime === "node" ? process.execPath : runtime;
    // A process that does not exit by itself, or not with 0, rejects here. It is killed before the provider call that
    // hangs would run into its own limit of 15 s.
    const { stdout } = await promisify(execFile)(command, [script], { timeout: 10_000, killSignal: "SIGKILL" });

    assert.deepEqual(JSON.parse(stdout), {
      start: "redirect",
      callback: "paid",
      large: ["error"],
      running: { state: "started", hasPass: true },
      state: "stopped",
      secondPaymentCalls: 0,
    });
  });
}
