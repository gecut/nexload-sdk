// A small app that network.test.mjs starts as its own process: node dns-app.mjs <address of a silent server>
import dns from "node:dns";

import { createHealthManager } from "@nexload-sdk/healthcheck";

import { dnsCheck } from "../../dist/index.js";

dns.setServers([process.argv[2]]);

const codes = [];

for (let run = 0; run < 10; run += 1) {
  // A manager of its own, because a run can share the query of the run before it.
  const report = await createHealthManager({
    service: { name: "test" },
    checks: [dnsCheck("dns", { hostname: "db.test", timeoutMs: 100 })],
  }).run("readiness");
  codes.push(report.checks[0].error?.code);
}

const finishedAt = performance.now();
// Nothing else is left to do, so the process ends as soon as no query holds it.
process.on("exit", () => {
  console.log(JSON.stringify({ codes, heldMs: performance.now() - finishedAt }));
});
