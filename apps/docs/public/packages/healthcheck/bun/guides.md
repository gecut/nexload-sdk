# Production Guides & Recipes

Monitoring Bun.serve() HTTP servers, tracking active WebSocket connections, and troubleshooting.

**Topic:** guides
**Package:** `@nexload-sdk/healthcheck-bun` v3.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/bun/guides/
## Protected Diagnostics and Metrics

The routes take a bearer token, basic authentication or an IPv4 allowlist. The caller sends `Authorization: Bearer <token>`:

```ts
import { createHealthRoute, createMetricsRoute } from "@nexload-sdk/healthcheck-bun";
import { toPrometheusText } from "@nexload-sdk/healthcheck-prometheus";

export const routes = {
  "/diagnostics": createHealthRoute(health, {
    scope: "diagnostics",
    includeDetails: true,
    protect: { bearerToken: process.env.HEALTH_DIAGNOSTICS_TOKEN },
  }),
  "/metrics": createMetricsRoute(health, {
    contentType: "text/plain; version=0.0.4; charset=utf-8",
    serialize: (report) => toPrometheusText(report),
    protect: { bearerToken: process.env.METRICS_TOKEN },
  }),
};
```

An unset token throws when the route is created. Pass `routes` to `Bun.serve({ routes })`, or call `GET(request)` and `HEAD(request)` of a route in your `fetch` handler.

***

## Shutdown

The Bun adapter tracks no signals, and `shutdownSignals` throws with it. Mark the manager in your own listener, and stop the server later:

```ts
process.on("SIGTERM", () => {
  health.setShutdownState(true, "SIGTERM");
  // Longer than the interval of the readiness probe times its failure threshold.
  setTimeout(() => void server.stop(), 10_000);
});
```

With `shutdownCheck()` registered, readiness answers `503` while the server still serves the open requests. A process with workers stops them together with the server: see [Shutdown order](https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md).

***

## Monitoring `Bun.serve()` Servers

Pass your `Bun.serve()` server instance into `bunServerMetricsCheck`:

```ts
import { bunServerMetricsCheck } from "@nexload-sdk/healthcheck-bun";

const server = Bun.serve({
  fetch: () => new Response("ok"),
});

health.register(bunServerMetricsCheck(server));
```

The check always reports `ok`. It records `pendingRequests` and `pendingWebSockets` from the server as metrics, so you can alert on them in your monitoring system. It has no thresholds of its own.

***

## Troubleshooting & Common Pitfalls

### 1. `bunServerMetricsCheck` Requires a Valid Server Instance

Ensure you pass the return value of `Bun.serve()` into `bunServerMetricsCheck`. Create the manager first, use it in the routes, and call `health.register(bunServerMetricsCheck(server))` when the server exists.

### 2. Runtime Name Output

`report.runtime.name` will report `"bun"`. If your telemetry tools look for `"node"`, configure your metric exporter to recognize Bun runtime identifiers.
