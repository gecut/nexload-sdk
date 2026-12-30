// Runs on Bun. Prints one JSON line for real-bun.test.mjs.
import os from "node:os";
import { createHealthManager, memoryCheck } from "@nexload-sdk/healthcheck";
import {
  bunRuntimeAdapter,
  bunRuntimeInfoCheck,
  bunServerMetricsCheck
} from "../../dist/index.js";

const server = globalThis.Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: () => new Response("ok"),
});

try {
  const runtime = bunRuntimeAdapter();
  const report = await createHealthManager({
    service: { name: "test" },
    runtime,
    checks: [memoryCheck(), bunRuntimeInfoCheck(), bunServerMetricsCheck(server)],
  }).run("diagnostics");

  // What Bun gives without a limit. The machine of the test can have one.
  process.constrainedMemory = () => os.totalmem();

  process.stdout.write(JSON.stringify({
    info: runtime.getRuntimeInfo(),
    uptimeSeconds: runtime.uptimeSeconds(),
    checks: Object.fromEntries(report.checks.map((check) => [check.name, check])),
    unlimited: runtime.getMemory(),
  }));
} finally {
  await server.stop(true);
}
