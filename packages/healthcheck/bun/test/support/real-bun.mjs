// Runs on Bun. Prints one JSON line for real-bun.test.mjs.
import os from "node:os";
import { createHealthManager, memoryCheck } from "@nexload-sdk/healthcheck";
import {
  bunRuntimeAdapter,
  bunRuntimeInfoCheck,
  bunServerMetricsCheck,
  createHealthRoute,
  createMetricsRoute
} from "../../dist/index.js";

const probed = createHealthManager({
  service: { name: "test" },
  checks: [{ name: "probe", scopes: ["readiness"], run: () => ({ status: "ok" }) }],
});

const server = globalThis.Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  routes: {
    "/readyz": createHealthRoute(probed, { scope: "readiness", format: "summary" }),
    "/metrics": createMetricsRoute(probed, {
      contentType: "text/plain",
      serialize: (report) => `status ${report.status}\n`,
      protect: { bearerToken: "abc" },
    }),
  },
  fetch: () => new Response("ok"),
});

async function answer(path, init) {
  const response = await fetch(new URL(path, server.url), init);

  return { status: response.status, health: response.headers.get("x-health-status"), body: await response.text() };
}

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
    routes: {
      get: await answer("/readyz"),
      head: await answer("/readyz", { method: "HEAD" }),
      refused: await answer("/metrics"),
      metrics: await answer("/metrics", { headers: { authorization: "Bearer abc" } }),
    },
  }));
} finally {
  await server.stop(true);
}
