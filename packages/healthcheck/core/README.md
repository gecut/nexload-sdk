# @nexload-sdk/healthcheck

**Runtime-neutral health orchestration, timeout-safe check execution, and monitoring reports for production services.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/healthcheck/core/) · [API reference](https://gecut.github.io/nexload-sdk/packages/healthcheck/core/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/healthcheck)](https://www.npmjs.com/package/@nexload-sdk/healthcheck)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Bun | Edge | Browser](https://img.shields.io/badge/runtime-Node%20%7C%20Bun%20%7C%20Edge%20%7C%20Browser-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Caveats](#caveats)
- [Migration](#migration)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/healthcheck` runs health checks and metric collectors with per-check timeouts, `AbortSignal` cancellation, and thrown-error isolation, producing a deterministic `HealthReport` for Kubernetes probes, diagnostics, and monitoring exporters. It solves tightly coupled health endpoints, uncaught probe exceptions crashing reports, and dependency failures accidentally triggering process restarts. It is for service authors across Node.js, Bun, Next.js, and Edge runtimes.

What it is not:

- Does not start an HTTP server or register framework routes. `@nexload-sdk/healthcheck/http` gives you `Request` -> `Response` handlers that your server mounts.
- Does not import Next.js, Payload, Prometheus, OpenTelemetry, Bun, `ping`, or `systeminformation`.
- Does not make database, cache, or HTTP failures fail liveness by default.
- Does not protect a route unless you set its `protect` option, or protect it in front of the app.
- Does not listen to process signals unless you set `shutdownSignals`.

## Philosophy

When modifying this package:

1. Keep the root package runtime-neutral and lightweight.
2. Do not import Payload, Next.js, Prometheus, OpenTelemetry, Bun, `ping`, or `systeminformation` from root.
3. `HealthManager.run()` must not reject because one check failed.
4. Every check receives an `AbortSignal`.
5. Every check result includes `observedAt` and `durationMs`.
6. Metrics should be raw numbers, booleans, strings, or null.
7. Dependency checks affect readiness, not liveness, by default.
8. Diagnostics must be protected.
9. Container limits must prefer cgroup v2/v1 over host OS values.
10. Prometheus labels must stay low-cardinality.

Built-in defaults avoid heavy diagnostics and high-cardinality metric labels.

- **Runtime-neutral core:** Zero external dependencies; runtime-specific probes live in separate adapter packages (`-node`, `-bun`, `-payload`).
- **Checks vs. collectors:** Checks determine aggregate health status (`ok`, `degraded`, `unhealthy`); collectors gather quantitative telemetry without altering status.
- **Fault isolation:** A thrown or timed-out check never rejects `health.run()`; every check receives an `AbortSignal` and records `observedAt` and `durationMs`.
- **Safe by default:** Public JSON (`toHealthJson`, `stringifyHealthJson`) suppresses error messages, causes, and details unless explicitly enabled.

```mermaid
flowchart TB
  M["createHealthManager()"] --> C["Checks (liveness / readiness / startup / diagnostics)"]
  M --> MC["Metric Collectors"]
  C --> R["HealthReport"]
  MC --> R
  R --> J["stringifyHealthJson()"]
  R --> P["@nexload-sdk/healthcheck-prometheus"]
  R --> O["@nexload-sdk/healthcheck-otel"]
  R --> H["@nexload-sdk/healthcheck/http"]
  H --> N["@nexload-sdk/healthcheck-next"]
  H --> B["@nexload-sdk/healthcheck-bun"]
```

## Install

```bash
pnpm add @nexload-sdk/healthcheck
# or
npm install @nexload-sdk/healthcheck
# or
yarn add @nexload-sdk/healthcheck
# or
bun add @nexload-sdk/healthcheck
```

Common integrations:

```bash
pnpm add @nexload-sdk/healthcheck-node
pnpm add @nexload-sdk/healthcheck-next
pnpm add @nexload-sdk/healthcheck-prometheus
pnpm add @nexload-sdk/healthcheck-payload payload
```

`payload` is an optional peer dependency of `@nexload-sdk/healthcheck-payload`; the root package does not depend on it.

| Package | Range | Required / Optional |
| --- | --- | --- |
| *(none)* | — | No peer dependencies |

## Quick start

```ts
import {
  createHealthManager,
  memoryCheck,
  runtimeInfoCheck,
  shutdownCheck,
  timerLagCheck,
} from "@nexload-sdk/healthcheck";

export const health = createHealthManager({
  service: { name: "api", version: process.env.APP_VERSION },
  runtime: "auto",
  checks: [
    shutdownCheck(),
    runtimeInfoCheck(),
    memoryCheck(),
    timerLagCheck(),
  ],
});

const report = await health.run("readiness");
report.status; // "ok" | "degraded" | "unhealthy"
```

`shutdownCheck()` needs to know that the service is shutting down: call `health.setShutdownState(true)`, or see [Shutdown](#shutdown).

## Usage

### How a run works

- **One call at a time.** Runs of the same scope and profile that overlap share the running call of each check and collector, so many probes at once give one query, not many. Each report has its own `metrics`, `details`, `error` and `resources`; treat objects nested deeper as read-only.
- **Every check and collector ends on time.** The limit is its own `timeoutMs`, then the one of `run()`, then `defaults.timeoutMs`, then 1000 ms. At the limit `ctx.signal` aborts and the check is reported as `CHECK_TIMEOUT`, also when it ignores the signal.
- **A call that does not settle blocks the next one.** While it is open, a new call of that check starts only when the old one is older than 30 seconds and older than 10 times its time limit. Until then the check is reported as `CHECK_TIMEOUT`.
- **`budgetMs` limits the whole run**, retries included. Checks that are still pending at its end are reported as `CHECK_TIMEOUT` and go on for the other callers.
- **Names are unique.** A second check, or a second collector, with a name that is taken throws `HEALTHCHECK_INVALID_CONFIG`. Call `unregister(name)` first to replace a definition. It removes the check and the collector of that name.
- **Wrong numbers are refused.** `timeoutMs` and `budgetMs` must be above 0 and at most 2147483647, `defaults.concurrency` a whole number of 1 or more, `retries.attempts` a whole number of 0 or more, `retries.delayMs` a number of 0 or more. `run()` rejects only for a wrong option, never for a failed check.

The end of the time limit does not stop a query that ignores `ctx.signal`. Set the limits of the client too:

```ts
import { Pool } from "pg";

// Both limits hold for every query of this pool.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 2000,
  statement_timeout: 2000,
});
```

### Node.js setup

<details>
<summary>Show example</summary>

```ts
import { createHealthManager, memoryCheck, shutdownCheck } from "@nexload-sdk/healthcheck";
import {
  containerMetricsCollector,
  containerResourceCheck,
  nodeRuntimeAdapter,
  processMetricsCollector,
} from "@nexload-sdk/healthcheck-node";

export const health = createHealthManager({
  service: { name: "api" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM", "SIGINT"],
  checks: [
    shutdownCheck(),
    memoryCheck(),
    containerResourceCheck({ scopes: ["diagnostics"] }),
  ],
  collectors: [
    processMetricsCollector(),
    containerMetricsCollector(),
  ],
});
```

</details>

### Bun setup

<details>
<summary>Show example</summary>

```ts
import { createHealthManager, shutdownCheck } from "@nexload-sdk/healthcheck";
import {
  bunRuntimeAdapter,
  bunServerMetricsCheck,
  createHealthRoute,
} from "@nexload-sdk/healthcheck-bun";

export const health = createHealthManager({
  service: { name: "bun-api" },
  runtime: bunRuntimeAdapter(),
  checks: [shutdownCheck()],
});

const server = Bun.serve({
  routes: {
    "/livez": createHealthRoute(health, { scope: "liveness", format: "summary" }),
    "/readyz": createHealthRoute(health, { scope: "readiness", format: "summary" }),
  },
  fetch: () => new Response("Not found", { status: 404 }),
});

health.register(bunServerMetricsCheck(server));
```

</details>

### Next.js App Router setup

<details>
<summary>Show example</summary>

Install:

```bash
pnpm add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-node @nexload-sdk/healthcheck-next
```

Create `src/lib/health.ts`:

```ts
import { createHealthManager, memoryCheck, shutdownCheck, timerLagCheck } from "@nexload-sdk/healthcheck";
import { containerResourceCheck, nodeRuntimeAdapter } from "@nexload-sdk/healthcheck-node";

export const health = createHealthManager({
  service: {
    name: "web",
    version: process.env.NEXT_PUBLIC_APP_VERSION,
    environment: process.env.NODE_ENV,
  },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM", "SIGINT"],
  checks: [
    shutdownCheck(),
    memoryCheck(),
    timerLagCheck(),
    containerResourceCheck({ scopes: ["diagnostics"] }),
  ],
});
```

Create `app/api/health/ready/route.ts`:

```ts
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "readiness",
  format: "json",
});
```

The route needs no segment config: it is served at request time with and without `cacheComponents`. See [healthcheck-next](../next/README.md).

Create a protected diagnostics route (configure the proxy to strip and set the trusted forwarding header):

```ts
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "diagnostics",
  format: "json",
  includeDetails: true,
  protect: {
    bearerToken: process.env.HEALTHCHECK_DIAGNOSTICS_TOKEN,
    trustProxy: true,
    allowCidrs: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"],
  },
});
```

</details>

### Docker and container resource detection

[healthcheck-node](../node/README.md) reads the cgroup v2/v1 limits of the container and the memory that all of its processes use. Use `nodeRuntimeAdapter()` in a container: `runtime: "auto"` compares the memory of this process alone with its limit.

`memoryCheck()` compares the used memory with the limit:

| State | Result |
| --- | --- |
| A limit | `ok`, `degraded` or `unhealthy` by the ratios |
| No limit | `ok`; `constrainedBytes`, `usedRatio` and `availableRatio` are `null` |
| No memory data, or a limit that the process may not read | `degraded` with `METRIC_UNAVAILABLE` |

### Monitoring exporters

<details>
<summary>Show example</summary>

Run `const report = await health.run("diagnostics")` with your configured manager before using these serializers.

JSON:

```ts
import { stringifyHealthJson } from "@nexload-sdk/healthcheck";

const body = stringifyHealthJson(report, { includeDetails: false, redact: true });
```

Prometheus/OpenMetrics:

```ts
import { toPrometheusText } from "@nexload-sdk/healthcheck-prometheus";

const text = toPrometheusText(report, { prefix: "nexload" });
```

Next.js metrics route:

```ts
import { createNextMetricsRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextMetricsRoute(health, {
  format: "prometheus",
  scope: "all",
  prefix: "nexload",
});
```

OpenTelemetry-friendly transforms:

```ts
import { toOtelMetricRecords, toOtelResourceAttributes } from "@nexload-sdk/healthcheck-otel";

const records = toOtelMetricRecords(report);
const attributes = toOtelResourceAttributes(report);
```

</details>

### Payload integration

<details>
<summary>Show example</summary>

```ts
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";
import { getPayload } from "payload";
import config from "@payload-config";

const payload = await getPayload({ config });

const check = payloadHealthCheck(payload, {
  collection: "users",
  limit: 1,
  depth: 0,
});
```

Use a small deterministic collection. Payload is an optional peer dependency of the Payload package only.

</details>

### Scopes and Kubernetes probes

| Scope | Purpose | Dependency failures | Recommended route |
| --- | --- | --- | --- |
| `liveness` | Process should keep running | No, not by default | `/livez` |
| `readiness` | Service can receive traffic | Yes | `/readyz` |
| `startup` | Startup has completed | Yes | `/startupz` |
| `diagnostics` | Protected operational detail | Usually non-critical | `/diagnostics` (protected) |

A run of `"all"` takes the checks of every scope. A check that is critical in one of its scopes is critical there, so the report of `"all"` can be `unhealthy`.

Two policies map a report to an HTTP status with `reportToHttpStatus(report, policy)`. The routes use the same function:

| Report | `DEFAULT_HTTP_STATUS_POLICY` | `STRICT_READINESS_HTTP_STATUS_POLICY` |
| --- | --- | --- |
| Every check is `ok` | 200 | 200 |
| Only optional (not critical) checks failed | 200 | 200 |
| A critical check is `degraded` | 200 | 503 |
| A critical check is `unhealthy` | 503 | 503 |

`statusToHttpStatus(status, policy)` sees the status alone. With the strict policy it gives 503 for every `degraded` report.

### Shutdown

```ts
import { createHealthManager, shutdownCheck } from "@nexload-sdk/healthcheck";
import { nodeRuntimeAdapter } from "@nexload-sdk/healthcheck-node";

export const health = createHealthManager({
  service: { name: "api" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM", "SIGINT"],
  checks: [shutdownCheck()],
});
```

- By default the manager listens to no signal. `shutdownSignals` marks it as shutting down when one arrives. Without the option, call `health.setShutdownState(true, "deploy")` yourself; otherwise readiness stays `ok` during a shutdown.
- `shutdownCheck()` runs in readiness only: a process that finishes its work is alive and must not be restarted.
- The option never ends or delays the process on its own. Without another listener the signal ends the process as usual, so there is no time to drain. An app or library with its own listener owns the exit: keep the process up until the load balancer has seen a failed readiness probe, then close the server. What comes after that, with workers, callbacks and a database, is in [Shutdown order](../../../docs/architecture/SHUTDOWN.md).
- The first arrival of a signal ends its tracking. `setShutdownState(false)` does not start it again.
- The option needs an adapter with `onShutdown`, such as `nodeRuntimeAdapter()`. With `"auto"` or `bunRuntimeAdapter()` it throws `HEALTHCHECK_INVALID_CONFIG`.

### HTTP routes

`@nexload-sdk/healthcheck/http` makes web-standard handlers for any server that speaks `Request` and `Response`:

```ts
import { createHealthRoute, createMetricsRoute } from "@nexload-sdk/healthcheck/http";
import { toPrometheusText } from "@nexload-sdk/healthcheck-prometheus";
import { health } from "@/lib/health";

export const readiness = createHealthRoute(health, {
  scope: "readiness",
  format: "summary",
  budgetMs: 800,
});

export const metrics = createMetricsRoute(health, {
  contentType: "text/plain; version=0.0.4; charset=utf-8",
  serialize: (report) => toPrometheusText(report),
  protect: { bearerToken: process.env.METRICS_TOKEN },
});

// readiness.GET(request) and readiness.HEAD(request) return a Response.
```

`healthcheck-bun` re-exports both factories. `healthcheck-next` has `createNextHealthRoute`, which is `createHealthRoute`, and `createNextMetricsRoute`, which brings the exporters. The options are under [Configuration](#configuration).

### Probes that call each other

When readiness of one service asks the readiness route of another, the inner route must answer before the outer check gives up. Give the inner route a budget that is shorter than the time limit of the outer check:

```ts
import { httpCheck } from "@nexload-sdk/healthcheck";
import { createHealthRoute } from "@nexload-sdk/healthcheck/http";
import { health } from "@/lib/health";

// In the inner service:
export const inner = createHealthRoute(health, { scope: "readiness", budgetMs: 800 });

// In the outer service:
export const outer = httpCheck("cms.readiness", "https://cms.internal/readyz", {
  method: "HEAD",
  timeoutMs: 1000,
});
```

Without the budget one slow optional check of the inner service makes the outer check time out, and a healthy service leaves the load balancer. Prefer `HEAD` or a small endpoint: `httpCheck` does not read a body without `validateBody`, and a large unread answer costs its connection.

### Custom checks and collectors

```ts
import { defineHealthCheck } from "@nexload-sdk/healthcheck";

const licenseCheck = defineHealthCheck({
  name: "license",
  scopes: ["readiness", "diagnostics"],
  critical: true,
  async run(ctx) {
    const valid = await verifyLicense({ signal: ctx.signal });

    return ctx.result({
      status: valid ? "ok" : "unhealthy",
      metrics: { valid },
      error: valid
        ? undefined
        : { code: "LICENSE_INVALID", message: "License is not valid." },
    });
  },
});
```

### HTTP dependency checks

```ts
import { httpCheck } from "@nexload-sdk/healthcheck";

const upstream = httpCheck("catalog-api", "https://catalog.internal/healthz", {
  timeoutMs: 1500,
  critical: false, // optional: its failure degrades the report
});
```

- `expectedStatus` accepts 200 to 399 by default. When you name a redirect status such as 302, also inside a range, the check does not follow redirects, so it sees that status. Set `redirect` to choose yourself.
- `validateBody` gets the whole body. A `false` and a thrown error both give `HTTP_BODY_MISMATCH`.
- `critical` is `{ readiness: true, diagnostics: false }` by default.

### JSON output and redaction

```ts
import { stringifyHealthJson } from "@nexload-sdk/healthcheck";

const body = stringifyHealthJson(report, {
  includeDetails: true,
  redaction: { redactUrls: "origin", includeErrorMessage: true },
});
```

The serializer accepts every value and never throws: a `Map` becomes an object, a `Set` a list, a `bigint` a string, an `Error` its name. `"[circular]"` and `"[unserializable]"` stand for what cannot be written. With `redact: true`, the default:

- In `details` and `resources` a value is `"[redacted]"` when its name contains `token`, `secret`, `password`, `authorization`, `cookie`, `apiKey`, `connectionString`, `databaseUrl` or `dsn`.
- In `details`, `resources` and error texts a URL loses its user and password, its query and its hash. `redactUrls: "origin"` also removes the path, `"full"` the whole URL. When the end of a password is not clear, the whole URL becomes `"[redacted-url]"`.
- `metrics` are not redacted. Never put a secret in a metric.

Inside a sentence a URL ends at the first space, and credentials without `://` are hidden only under a secret name. So do not rely on redaction for text that you write yourself.

### Troubleshooting error codes

- `CHECK_TIMEOUT`: The check, or the budget of the run, ran out of time.
- `CHECK_ABORTED`: The caller aborted the run.
- `CHECK_THROWN`: The check threw; the report stayed valid.
- `HEALTHCHECK_DEPENDENCY_UNAVAILABLE`: An HTTP dependency could not be reached.
- `HTTP_STATUS_MISMATCH`, `HTTP_BODY_MISMATCH`: The dependency answered, but not as expected.
- `METRIC_UNAVAILABLE`: Memory data, or the memory limit, could not be read.
- `HEALTHCHECK_ROUTE_UNAUTHORIZED`: A protected route rejected the request (401).
- `HEALTHCHECK_TOKEN_MISSING`: A route with `onMissingToken: "unavailable"` has no token (503).
- `HEALTHCHECK_INVALID_CONFIG`: The `name` of the error that a wrong option throws.

## API

### Root entry (`@nexload-sdk/healthcheck`)

| Export | Kind | Summary |
| --- | --- | --- |
| `createHealthManager` | `function` | Creates a `HealthManager` instance |
| `defineHealthCheck` | `function` | Typed helper for defining checks |
| `defineMetricCollector` | `function` | Typed helper for defining collectors |
| `runtimeInfoCheck`, `shutdownCheck`, `startupCheck`, `timerLagCheck`, `memoryCheck`, `httpCheck` | `function` | Built-in runtime-neutral health checks |
| `runtimeMetricsCollector` | `function` | Built-in runtime metrics collector |
| `summarizeChecks`, `aggregateStatus` | `function` | Status aggregation and summary helpers |
| `reportToHttpStatus`, `statusToHttpStatus`, `DEFAULT_HTTP_STATUS_POLICY`, `STRICT_READINESS_HTTP_STATUS_POLICY` | `function` / `const` | HTTP status mapping |
| `toHealthJson`, `stringifyHealthJson` | `function` | Redacted JSON serialization |
| `genericRuntimeAdapter`, `autoRuntimeAdapter` | `function` | Runtime adapters |
| `createAbortSignal`, `sleep` | `function` | Timeout and cancellation utilities |
| `HEALTH_ERROR_CODES` / `HealthErrorCode` | `const` / `type` | Standard error code constants and union |
| `HealthManager`, `HealthReport`, `HealthScope`, `HealthStatus`, `RuntimeAdapter`, etc. | `type` | TypeScript types (`export type *`) |

### HTTP entry (`@nexload-sdk/healthcheck/http`)

| Export | Kind | Summary |
| --- | --- | --- |
| `createHealthRoute` | `function` | `{ GET, HEAD }` for the report of a scope |
| `createMetricsRoute` | `function` | `{ GET, HEAD }` for a monitoring system, always with status 200 |
| `HealthRoute`, `HealthRouteManager`, `HealthRouteOptions`, `HealthRouteProtection`, `MetricsRouteOptions` | `type` | Types of the routes |

## Configuration

`createHealthManager(options)` accepts:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `service` | `ServiceIdentity` | Required | Service `{ name, version?, environment?, instanceId? }` |
| `runtime` | `RuntimeAdapter \| "auto"` | `"auto"` | Runtime adapter or `"auto"` detection |
| `environment` | `EnvironmentIdentity` | `undefined` | Optional deployment environment metadata |
| `defaults.timeoutMs` | `number` | `1000` | Default per-check timeout in milliseconds |
| `defaults.concurrency` | `number` | `8` | How many checks run at once, and how many collectors after them |
| `defaults.unhealthyOnTimeout` | `boolean` | `true` | Set `false` to mark timed-out checks `degraded` instead of `unhealthy` |
| `defaults.includeStack` | `boolean` | `false` | Include error stack traces in raw results |
| `defaults.profile` | `HealthDataProfile` | `"summary"` | Default context profile |
| `profiles` | Per-scope `HealthDataProfile` | `undefined` | Context hints for checks and collectors |
| `redaction` | Redaction options | `undefined` | Deprecated and ignored by the manager; pass `redaction` to `toHealthJson` or `stringifyHealthJson` instead |
| `checks` | `readonly HealthCheckDefinition[]` | `[]` | Initial checks to register |
| `collectors` | `readonly MetricCollectorDefinition[]` | `[]` | Initial collectors to register |
| `shutdownSignals` | `readonly string[]` | none | Signals that mark the manager as shutting down. Needs an adapter with `onShutdown` |

`health.run(scope, options)` accepts:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `budgetMs` | `number` | no limit | The longest time the whole run may take |
| `timeoutMs` | `number` | `defaults.timeoutMs` | Limit of each check and collector that has none of its own |
| `signal` | `AbortSignal` | `undefined` | Ends the run for this caller. A shared check goes on for the others |
| `profile` | `HealthDataProfile` | by scope | Context hint for checks and collectors |
| `includeStacks` | `boolean` | `defaults.includeStack` | Stack of a thrown error in the raw report |

`createHealthRoute(manager, options)` accepts:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `HealthScope` | Required | Scope to run |
| `format` | `"json" \| "summary"` | `"json"` | `"summary"` has only status, scope, time, duration and counts |
| `httpStatus` | `HealthHttpStatusPolicy` | `DEFAULT_HTTP_STATUS_POLICY` | Status of the answer |
| `includeDetails` | `boolean \| ((request) => boolean)` | `false` | Details in the `json` format |
| `headers` | `HeadersInit \| ((report) => HeadersInit)` | `undefined` | Headers to add. `cache-control` stays `no-store, max-age=0` |
| `budgetMs` | `number` | no limit | Budget of the run |
| `protect` | `HealthRouteProtection` | `undefined` | Who may read the route |

`createMetricsRoute(manager, options)` accepts `contentType` and `serialize`, both required, and `scope` (default `"all"`), `protect` and `budgetMs`.

`protect` accepts the fields below. A request must pass every policy that is set, and a wrong setting throws `HEALTHCHECK_INVALID_CONFIG` when the route is created.

| Field | Description |
| --- | --- |
| `bearerToken` | Expected as `Authorization: Bearer <token>`. White space around the configured token is ignored |
| `onMissingToken` | `"throw"` (default) refuses an unset or empty token when the route is created. `"unavailable"` answers 503 and runs no check, for a build without the secrets of the runtime. Needs the key `bearerToken`, also when its value is `undefined` |
| `basicAuth` | `{ username, password }`. Not together with `bearerToken` |
| `allowIps`, `allowCidrs` | IPv4 addresses, and ranges with a prefix such as `10.0.0.0/8`. Both need `trustProxy: true` |
| `trustProxy`, `proxyHeader`, `trustedProxyHops` | Where the client address stands, see [healthcheck-next](../next/README.md#caveats) |

## Runtime and compatibility

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `>=22.12.0`.
- **Runtimes:** Node.js, Bun, Edge, and browsers.

## Caveats

> [!CAUTION]
> Never put database, cache, or external HTTP checks in `liveness` unless you intentionally want transient dependency failures to restart the process.

> [!WARNING]
> Public probe routes should return minimal data. Diagnostics and metrics can expose runtime versions, process metrics, dependency names, and failure details; protect them with authentication, private networking, IP allowlists, or reverse-proxy rules. Public JSON suppresses error messages and causes by default. Only enable `redaction.includeErrorMessage` or `includeDetails: true` on authenticated or private-network routes, and never expose environment variables, secrets, cookies, authorization headers, database URLs, connection strings, or raw stack traces.

> [!NOTE]
> `profiles` are context hints passed to checks and collectors; they do not filter report output automatically. Use `toHealthJson()` or `stringifyHealthJson()` to control response details.

## Migration

### From 5.x

- Duplicate names throw. Call `unregister(name)` before you register a definition again.
- Add `shutdownSignals: ["SIGTERM", "SIGINT"]` to keep the signal tracking of `nodeRuntimeAdapter()`.
- `shutdownCheck()` left liveness. `shutdownCheck({ scopes: ["liveness", "readiness"] })` brings it back.
- `memoryCheck()` is `ok` without a memory limit.
- A failed optional check keeps 200 under `STRICT_READINESS_HTTP_STATUS_POLICY`.
- A route token needs the `Bearer` scheme.

The changelog shows every change with its before and after.

### From the class-based API

- `HealthCheckType` is replaced by `HealthScope`.
- Class-based checks are replaced by `defineHealthCheck()` factories.
- `HealthManager` construction is replaced by `createHealthManager()`.
- `NetworkHealthCheck` is replaced by `httpCheck()` plus `@nexload-sdk/healthcheck-node` `tcpCheck()` and `dnsCheck()`.
- Payload integration moved to `@nexload-sdk/healthcheck-payload`.
- Core types are re-exported with `export type *` (type positions only; use `import type`, required under `verbatimModuleSyntax`).
- Root no longer depends on `payload`, `ping`, `systeminformation`, logger, or env packages.
- Metrics use raw numbers, booleans, or null where possible.

## Related packages

- [healthcheck-node](../node/README.md) — Node.js runtime, cgroup, TCP, and DNS probes
- [healthcheck-bun](../bun/README.md) — Bun runtime adapter and server metrics
- [healthcheck-next](../next/README.md) — Next.js App Router route handlers
- [healthcheck-prometheus](../prometheus/README.md) — Prometheus / OpenMetrics text serializer
- [healthcheck-otel](../otel/README.md) — OpenTelemetry resource and metric mappers
- [healthcheck-payload](../payload/README.md) — Payload CMS readiness check

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/healthcheck/skills/`:

- `healthcheck-core` — `skills/healthcheck-core/SKILL.md`
- `healthcheck-custom-checks` — `skills/healthcheck-custom-checks/SKILL.md`
- `healthcheck-diagnostics-security` — `skills/healthcheck-diagnostics-security/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
