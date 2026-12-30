import { createHealthManager, defineHealthCheck, shutdownCheck } from "@nexload-sdk/healthcheck";
import { nodeRuntimeAdapter } from "@nexload-sdk/healthcheck-node";
import { logger } from "@nexload-sdk/logger";

const log = logger.child({ module: "health" });

export const health = createHealthManager({
  service: { name: "next-fixture" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM"],
  checks: [
    shutdownCheck(),
    defineHealthCheck({
      name: "fixture",
      scopes: ["readiness", "diagnostics"],
      run() {
        // A real check that passes writes nothing. The test counts these lines to know when checks run.
        log.info({ event: "fixture.check.ran" }, "Check ran");

        return { status: "ok" };
      },
    }),
  ],
});
