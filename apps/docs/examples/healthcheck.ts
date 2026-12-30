import {
  createHealthManager,
  shutdownCheck,
  stringifyHealthJson,
} from "@nexload-sdk/healthcheck";

const health = createHealthManager({
  service: { name: "api" },
  runtime: "auto",
  checks: [shutdownCheck()],
});

// The app tells the manager when it shuts down. Readiness is "unhealthy" from then on.
export const drain = () => health.setShutdownState(true, "deploy");

const report = await health.run("readiness");
export const json = stringifyHealthJson(report);
