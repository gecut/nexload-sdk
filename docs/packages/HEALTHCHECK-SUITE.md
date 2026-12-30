# Healthcheck Suite

The **Healthcheck Suite** is a family of 7 packages for liveness, readiness and diagnostics of a service. The core knows no web framework, runtime or monitoring system. The other packages connect it to one each. No package has a dependency from outside the suite. The full reference is the README of each package under `packages/healthcheck/*`.

---

## 1. Core Architecture (`@nexload-sdk/healthcheck`)

- **Checks (`defineHealthCheck`):** named assertions about one subsystem or dependency. A check returns the status `ok`, `degraded` or `unhealthy`.
- **Collectors (`defineMetricCollector`):** gather metrics (memory, CPU, uptime) and never change the status.
- **Scopes (`HealthScope`):** the purpose of a run.
  - `liveness`: should the process keep running? Dependencies do not belong here.
  - `readiness`: can the service take traffic now?
  - `startup`: has the bootstrap finished?
  - `diagnostics`: protected detail for operators.
- **Manager (`createHealthManager`):** registers checks and collectors, runs them with a time limit for each one and a limit on concurrency, and returns a `HealthReport`. A check that throws or runs out of time never rejects `run()`. Runs of the same scope and profile that overlap share the running call of a check. A name that is taken throws. `HealthManager` is exported as a type only.
- **Time limits:** `timeoutMs` limits one check or collector, `budgetMs` of `run()` or of a route limits the whole run. A probe that calls the route of another service needs a longer limit than the budget of that route, for example 1000 ms and `budgetMs: 800`. A time limit does not stop a query that ignores the signal, so also set `statement_timeout` and `connectionTimeoutMillis` on the database pool.
- **Shutdown:** `shutdownCheck` fails readiness, not liveness, while the service shuts down. The manager learns about it from `setShutdownState(true)`, or from `shutdownSignals: ["SIGTERM"]` with `nodeRuntimeAdapter()`. It listens to no signal by default. The steps after that are in [Shutdown order](../architecture/SHUTDOWN.md).
- **Criticality:** only a critical check can make the report `unhealthy`; any other failure makes it `degraded`. Without the `critical` option a check is critical in `readiness` and `startup`, and not in `liveness` and `diagnostics`. In a run of `"all"` a check is critical when it is critical in one of its scopes.

---

## 2. The 7 Packages & Their Responsibilities

### 1. `@nexload-sdk/healthcheck` (Core)
- **Path:** `packages/healthcheck/core`
- **Checks:** `shutdownCheck`, `startupCheck`, `memoryCheck`, `timerLagCheck`, `runtimeInfoCheck`, `httpCheck`. **Collector:** `runtimeMetricsCollector`.
- **Memory:** `memoryCheck` is `ok` without a memory limit and `degraded` when the data or the limit cannot be read.
- **Output:** `toHealthJson` and `stringifyHealthJson` leave out error messages, causes and details unless you ask for them, and remove credentials from URLs. `reportToHttpStatus` maps `ok` and `degraded` to 200 and `unhealthy` to 503; with `STRICT_READINESS_HTTP_STATUS_POLICY` a degraded critical check gives 503 and a failed optional check keeps 200.
- **Routes (`@nexload-sdk/healthcheck/http`):** `createHealthRoute(manager, { scope })` and `createMetricsRoute(manager, { contentType, serialize })` return `GET` and `HEAD`, `Request` to `Response`, for any framework.

### 2. `@nexload-sdk/healthcheck-node`
- **Path:** `packages/healthcheck/node`
- **Runtime:** `nodeRuntimeAdapter` reads process, OS and cgroup values, and tracks `shutdownSignals`.
- **Checks:** `containerResourceCheck`, `tcpCheck`, `dnsCheck`. **Collectors:** `processMetricsCollector`, `containerMetricsCollector`.
- **Containers:** `readContainerResourceSnapshot` reads the memory and CPU limits of Linux cgroup v2 and v1. The usage ratio leaves out the page cache that the kernel can free. Use the Node adapter in containers: `runtime: "auto"` sees only its own process.
- **Caveat:** creates no HTTP endpoint.

### 3. `@nexload-sdk/healthcheck-bun`
- **Path:** `packages/healthcheck/bun`
- **Runtime:** `bunRuntimeAdapter` reads the memory of the process and its limit. It tracks no signals.
- **Routes:** re-exports `createHealthRoute` and `createMetricsRoute`, which fit `Bun.serve({ routes })`.
- **Checks:** `bunRuntimeInfoCheck` reports version, revision and platform. `bunServerMetricsCheck(server)` reports `pendingRequests` and `pendingWebSockets` of a `Bun.serve` server. It does not count requests.

### 4. `@nexload-sdk/healthcheck-next`
- **Path:** `packages/healthcheck/next`
- **Routes:** `createNextHealthRoute(manager, { scope })` and `createNextMetricsRoute(manager, { format })` return `GET` and `HEAD`, with `format` `"prometheus"`, `"openmetrics"` or `"json"` for metrics. Each route has the one format of its options; the request does not choose it.
- **Request time:** a route reads the request before it runs a check, so Next.js serves it at request time without segment config. With `cacheComponents` Next.js refuses `dynamic`, `revalidate`, `fetchCache`, `runtime` and `dynamicParams` in a route file. Keep health routes out of the matcher of `proxy.ts`.
- **Headers:** `Cache-Control: no-store, max-age=0`, which the `headers` option cannot replace, and `x-health-status`, `x-health-scope`, `x-health-duration-ms` and `x-health-service`.
- **Protection (`protect`):** a bearer token (`Authorization: Bearer <token>`) or basic authentication, and IPv4 addresses or CIDR ranges. The client address is read from the right end of the proxy header; `trustedProxyHops` (default `1`) sets how many proxies you trust, so `CDN -> nginx -> app` needs `2`. An unset token throws when the route is created, or answers 503 with `onMissingToken: "unavailable"`.

### 5. `@nexload-sdk/healthcheck-prometheus`
- **Path:** `packages/healthcheck/prometheus`
- **Output:** `toPrometheusText` and `toOpenMetricsText` write the status and duration of the run and of each check, and the metrics of the collectors, for example `nexload_health_status{scope="readiness",service="api",status="ok"} 1`. The prefix is an option.
- **Format:** all samples of a metric stand under one `# TYPE` line. `includeDescriptions` adds `# HELP` lines.
- **Limits:** metrics inside a check result are not exported. Only a fixed set of label names and those in `allowedLabels` pass. Samples that become equal without a dropped label are written once, and `health_export_dropped_samples` counts the others. It needs no `prom-client`.

### 6. `@nexload-sdk/healthcheck-otel`
- **Path:** `packages/healthcheck/otel`
- **Output:** `toOtelResourceAttributes` and `toOtelMetricRecords` turn a report into plain objects. A record holds a number, and the status is only in the value (`1`, `0.5`, `0`), not in an attribute. Nothing is exported or registered; your OpenTelemetry setup does that.

### 7. `@nexload-sdk/healthcheck-payload`
- **Path:** `packages/healthcheck/payload`
- **Check:** `payloadHealthCheck(payload, { collection })` runs one `payload.find` with `limit: 1` and `depth: 0`, in `readiness` by default. The query counts no documents unless you set `expectedMinDocuments`, which asks for a number of them. `name` and `critical` are options.

---

## 3. Example: Composing Healthcheck in a Nexload Service

```typescript
import { createHealthManager, shutdownCheck } from "@nexload-sdk/healthcheck";
import { nodeRuntimeAdapter, processMetricsCollector, tcpCheck } from "@nexload-sdk/healthcheck-node";
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";
import { toPrometheusText } from "@nexload-sdk/healthcheck-prometheus";
import { getPayload } from "payload";
import config from "@payload-config";

const payload = await getPayload({ config });

export const health = createHealthManager({
  service: { name: "cms" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM", "SIGINT"],
  checks: [
    shutdownCheck(),
    tcpCheck("postgres-tcp", { host: "postgres", port: 5432, timeoutMs: 2000 }),
    payloadHealthCheck(payload, { collection: "users" }),
  ],
  collectors: [processMetricsCollector()],
});

const readiness = await health.run("readiness"); // readiness.status: "ok" | "degraded" | "unhealthy"
const metrics = toPrometheusText(await health.run("all"));
```
