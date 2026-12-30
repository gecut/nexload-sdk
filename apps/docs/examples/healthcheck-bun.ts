import { createHealthManager } from "@nexload-sdk/healthcheck";
import {
  bunRuntimeAdapter,
  bunServerMetricsCheck,
  type BunServerLike,
  createHealthRoute,
} from "@nexload-sdk/healthcheck-bun";

declare const server: BunServerLike;

export const health = createHealthManager({
  service: { name: "bun-api" },
  runtime: bunRuntimeAdapter(),
  checks: [bunServerMetricsCheck(server)],
});

// Pass it to Bun.serve({ routes }).
export const routes = {
  "/readyz": createHealthRoute(health, { scope: "readiness", format: "summary" }),
};
