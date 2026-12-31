# Overview & Quick Start

Runtime-neutral service healthcheck manager for liveness, readiness, startup, and diagnostics orchestration.

**Topic:** overview
**Package:** `@nexload-sdk/healthcheck` v6.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/core/
**Package:** `@nexload-sdk/healthcheck`

**Workspace version:** `6.0.0`

Runtime-neutral health orchestration and monitoring report foundation for production services.

[npm](https://www.npmjs.com/package/@nexload-sdk/healthcheck) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/healthcheck/core)

`@nexload-sdk/healthcheck` provides a runtime-neutral health orchestration engine for modern backend services. It manages checks, collectors, timeouts, cancellation, and status aggregation, returning a deterministic `HealthReport`.

***

## 10-Second Code Snippet

```ts
import { createHealthManager, memoryCheck, shutdownCheck } from "@nexload-sdk/healthcheck";

export const health = createHealthManager({
  service: { name: "api-service", version: "1.0.0" },
  checks: [shutdownCheck(), memoryCheck()],
});

// Run readiness probe for Kubernetes / Dokploy / Docker
const report = await health.run("readiness");
report.status; // "ok" | "degraded" | "unhealthy"
```

***

## What You Get

* **Multi-Scope Orchestration**: Native support for `liveness`, `readiness`, `startup`, and protected `diagnostics` scopes.
* **Checks vs. Collectors**:
  * **Check**: Can impact aggregate service status (e.g. database connectivity, Redis ping, shutdown signals).
  * **Collector**: Observational only; captures telemetry and measurements (e.g. CPU load, memory RSS) without triggering container restarts.
* **Bounded Execution**: Every check and collector ends at its time limit, overlapping runs share one call per check, and `budgetMs` limits a whole run.
* **Routes for any framework**: `createHealthRoute` and `createMetricsRoute` of `@nexload-sdk/healthcheck/http` turn a `Request` into a `Response`, with optional protection.
* **Safe Output**: Error messages, causes and details are left out by default. In details and error texts, values with a secret name are hidden and URLs lose their credentials, query and hash.
* **Runtime Neutrality**: Pure TypeScript core with zero Node-only assumptions; runs seamlessly on Node.js, Bun, and edge runtimes.

***

## Installation & Requirements

```bash
pnpm add @nexload-sdk/healthcheck
```

With alternative package managers:

```bash
# npm
npm install @nexload-sdk/healthcheck

# bun
bun add @nexload-sdk/healthcheck
```

Requires Node `>=22.12.0` or Bun `>=1.0.0`. The package is ESM-only and side-effect free.

***

## Core Concepts: The Four Scopes

| Scope | Probe Question | Failure Consequence | Recommended Checks |
|---|---|---|---|
| **`liveness`** | Is the process deadlocked or stuck in an unrecoverable state? | Container / process restart | Timer lag, a frozen worker. **Never downstream databases, and not the shutdown state!** |
| **`readiness`** | Can this replica accept incoming client traffic? | Temporarily removed from load balancer pool | Database availability, Redis connection, memory limit, shutdown state. |
| **`startup`** | Has slow initialization or schema migration finished? | Delays liveness evaluation during boot | Database migrations, asset pre-compilation. |
| **`diagnostics`** | What is the detailed operational health state? | Protected behind auth token | Detailed memory breakdown, active connections, queue depth. |

***

## Quick Start: Creating a Production Manager

```ts
import {
  createHealthManager,
  memoryCheck,
  runtimeInfoCheck,
  shutdownCheck,
} from "@nexload-sdk/healthcheck";

export const health = createHealthManager({
  service: {
    name: "user-service",
    version: process.env.APP_VERSION ?? "1.0.0",
  },
  checks: [
    shutdownCheck(),
    runtimeInfoCheck(),
    memoryCheck({
      usedRatio: { degraded: 0.85, unhealthy: 0.95 },
    }),
  ],
});

// Execute readiness probe
const report = await health.run("readiness");
if (report.status === "unhealthy") {
  process.exitCode = 1;
}
```

`shutdownCheck()` reads the shutdown state of the manager. Set it with `health.setShutdownState(true)`, or let the Node adapter set it: see [Shutdown](./guides/#shutdown).

`memoryCheck()` judges only a memory limit. Without one it is `ok` and the ratios are `null`.

***

## Next Steps

* Explore [Production Guides & Custom Checks](./guides/) for database checks, timeout policies, and status aggregation rules.
* View the complete [API Reference & Signatures](./api/) for all exported symbols and configuration types.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)

[Playground](./playground/)
