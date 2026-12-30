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
- **Manager (`createHealthManager`):** registers checks and collectors, runs them with a time limit for each check and a limit on concurrency, and returns a `HealthReport`. A check that throws or runs out of time never rejects `run()`. `HealthManager` is exported as a type only.
- **Criticality:** only a critical check can make the report `unhealthy`; any other failure makes it `degraded`. Without the `critical` option a check is critical in `readiness` and `startup`, and not in `liveness` and `diagnostics`.

---

## 2. The 7 Packages & Their Responsibilities

### 1. `@nexload-sdk/healthcheck` (Core)
- **Path:** `packages/healthcheck/core`
- **Checks:** `shutdownCheck`, `startupCheck`, `memoryCheck`, `timerLagCheck`, `runtimeInfoCheck`, `httpCheck`. **Collector:** `runtimeMetricsCollector`.
- **Output:** `toHealthJson` and `stringifyHealthJson` leave out error messages, causes and details unless you ask for them. `statusToHttpStatus` maps `ok` and `degraded` to 200 and `unhealthy` to 503; `STRICT_READINESS_HTTP_STATUS_POLICY` maps `degraded` to 503.

### 2. `@nexload-sdk/healthcheck-node`
- **Path:** `packages/healthcheck/node`
- **Runtime:** `nodeRuntimeAdapter` reads process, OS and cgroup values.
- **Checks:** `containerResourceCheck`, `tcpCheck`, `dnsCheck`. **Collectors:** `processMetricsCollector`, `containerMetricsCollector`.
- **Containers:** `readContainerResourceSnapshot` reads the memory and CPU limits of Linux cgroup v2 and v1.
- **Caveat:** creates no HTTP endpoint.

### 3. `@nexload-sdk/healthcheck-bun`
- **Path:** `packages/healthcheck/bun`
- **Runtime:** `bunRuntimeAdapter`.
- **Checks:** `bunRuntimeInfoCheck` reports version, revision and platform. `bunServerMetricsCheck(server)` reports `pendingRequests` and `pendingWebSockets` of a `Bun.serve` server. It does not count requests.

### 4. `@nexload-sdk/healthcheck-next`
- **Path:** `packages/healthcheck/next`
- **Routes:** `createNextHealthRoute(manager, { scope })` returns `GET` and `HEAD`. `createNextMetricsRoute(manager, { format })` returns `GET`, with `format` `"prometheus"`, `"openmetrics"` or `"json"`. Each route has the one format of its options; the request does not choose it.
- **Headers:** `Cache-Control: no-store, max-age=0`, and `x-health-status`, `x-health-scope`, `x-health-duration-ms` and `x-health-service`.
- **Protection (`protect`):** a bearer token or basic authentication, and IPv4 addresses or CIDR ranges. The client address is read from the right end of the proxy header; `trustedProxyHops` (default `1`) sets how many proxies you trust, so `CDN -> nginx -> app` needs `2`.

### 5. `@nexload-sdk/healthcheck-prometheus`
- **Path:** `packages/healthcheck/prometheus`
- **Output:** `toPrometheusText` and `toOpenMetricsText` write the status and duration of the run and of each check, and the metrics of the collectors, for example `nexload_health_status{scope="readiness",service="api",status="ok"} 1`. The prefix is an option.
- **Limits:** metadata lines are off by default (`includeDescriptions` adds descriptions, types are never written). Metrics inside a check result are not exported. Only a fixed set of label names passes. It needs no `prom-client`.

### 6. `@nexload-sdk/healthcheck-otel`
- **Path:** `packages/healthcheck/otel`
- **Output:** `toOtelResourceAttributes` and `toOtelMetricRecords` turn a report into plain objects. Nothing is exported or registered; your OpenTelemetry setup does that.

### 7. `@nexload-sdk/healthcheck-payload`
- **Path:** `packages/healthcheck/payload`
- **Check:** `payloadHealthCheck(payload, { collection })` runs one `payload.find` with `limit: 1` and `depth: 0`, in `readiness` by default. `expectedMinDocuments` also asks for a number of documents.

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
