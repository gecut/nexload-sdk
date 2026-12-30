# @nexload-sdk/healthcheck-bun

**Bun runtime adapter and `Bun.serve` metrics checks for `@nexload-sdk/healthcheck`.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/healthcheck/bun/) · [API reference](https://gecut.github.io/nexload-sdk/packages/healthcheck/bun/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/healthcheck-bun)](https://www.npmjs.com/package/@nexload-sdk/healthcheck-bun)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Bun](https://img.shields.io/badge/runtime-Bun-lightgrey.svg)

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
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/healthcheck-bun` provides a `RuntimeAdapter` for Bun (`bunRuntimeAdapter`), a Bun runtime diagnostics check (`bunRuntimeInfoCheck`), a `Bun.serve` metrics check (`bunServerMetricsCheck`), and the route factories of `@nexload-sdk/healthcheck/http` for `Bun.serve`. It solves reporting Bun version, revision, and active request/WebSocket counts inside `@nexload-sdk/healthcheck` reports. It is for Bun HTTP services and APIs.

What it is not:

- Not an HTTP server. You mount the routes in your own `Bun.serve`.
- Not a cgroup container probe (unlike `@nexload-sdk/healthcheck-node`). It knows the memory limit, but no CPU limit and no usage of other processes in the container.
- Not a signal handler. Call `setShutdownState(true)` yourself.

## Philosophy

- **Lightweight global inspection:** Reads `globalThis.Bun` and `globalThis.process` safely without crashing if fields are absent.
- **Diagnostics by default:** `bunRuntimeInfoCheck` and `bunServerMetricsCheck` default to `scopes: ["diagnostics"]` and `critical: false`.

## Install

```bash
bun add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-bun
# or
pnpm add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-bun
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| *(none)* | — | No peer dependencies (`@nexload-sdk/healthcheck` is a direct dependency) |

## Quick start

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
    "/diagnostics": createHealthRoute(health, {
      scope: "diagnostics",
      includeDetails: true,
      protect: { bearerToken: process.env.HEALTHCHECK_DIAGNOSTICS_TOKEN },
    }),
  },
  fetch: () => new Response("Not found", { status: 404 }),
});

health.register(bunServerMetricsCheck(server));
```

Create the manager first and register `bunServerMetricsCheck` when the server exists. An unset `bearerToken` throws at the start of the app.

## Usage

### Routes without the `routes` option

`Bun.serve({ routes })` needs Bun 1.2.3 or later. In a `fetch` handler, call the handler of the method:

```ts
import { createHealthRoute } from "@nexload-sdk/healthcheck-bun";
import { health } from "@/lib/health";

const readiness = createHealthRoute(health, { scope: "readiness", format: "summary" });

export function handle(request: Request): Promise<Response> | Response {
  if (new URL(request.url).pathname === "/readyz") {
    return request.method === "HEAD" ? readiness.HEAD(request) : readiness.GET(request);
  }

  return new Response("Not found", { status: 404 });
}
```

The options of `createHealthRoute` and `createMetricsRoute` are in the [core README](../core/README.md#configuration).

### Shutdown

Mark the manager first and stop the server later, so the load balancer sees a failed readiness probe while the server still answers:

```ts
import { health } from "@/lib/health";

const server = Bun.serve({ fetch: () => new Response("ok") });

process.on("SIGTERM", () => {
  health.setShutdownState(true, "SIGTERM");
  // Longer than the interval of the readiness probe times its failure threshold.
  setTimeout(() => void server.stop(), 10_000);
});
```

`shutdownSignals` throws with `bunRuntimeAdapter()`, because the adapter has no `onShutdown`. A process with workers stops them together with the server: see [Shutdown order](../../../docs/architecture/SHUTDOWN.md).

### Checking Bun runtime info

```ts
import { bunRuntimeInfoCheck } from "@nexload-sdk/healthcheck-bun";

const runtimeCheck = bunRuntimeInfoCheck({ scopes: ["diagnostics"] });
```

`bunRuntimeInfoCheck` reports `"ok"` when `ctx.runtime.getRuntimeInfo().name === "bun"` and `"degraded"` otherwise.

## API

### Root entry (`@nexload-sdk/healthcheck-bun`)

| Export | Kind | Summary |
| --- | --- | --- |
| `bunRuntimeAdapter` | `function` | `RuntimeAdapter` reading Bun version, revision, uptime, process memory, and the memory limit |
| `bunRuntimeInfoCheck` | `function` | Check `"bun.runtime"` reporting uptime and runtime details |
| `bunServerMetricsCheck` | `function` | Check `"bun.server.metrics"` reporting `pendingRequests` and `pendingWebSockets` |
| `createHealthRoute`, `createMetricsRoute` | `function` | The routes of `@nexload-sdk/healthcheck/http`, with their types |
| `BunServerLike` | `interface` | Structural type matching `Bun.serve()` return object |

## Configuration

| Function | Option | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `bunRuntimeInfoCheck` | `scopes` | `readonly HealthScope[]` | `["diagnostics"]` | Scopes where the check runs |
| `bunServerMetricsCheck` | `scopes` | `readonly HealthScope[]` | `["diagnostics"]` | Scopes where the check runs |

## Runtime and compatibility

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `>=22.12.0`, for tools that load the package outside Bun.
- **Runtime:** Designed for Bun, and tested with Bun 1.4.

## Caveats

> [!NOTE]
> `bunRuntimeAdapter()` compares the resident memory of this process with the limit that Bun reports. Without a limit the ratios are `null` and `memoryCheck()` is `ok`. Without a limit Bun reports the memory of the host, so a real limit that equals the host memory also counts as no limit.

> [!WARNING]
> Protect endpoints exposing `bun.runtime` or `bun.server.metrics` diagnostics so runtime versions and server load are not leaked publicly.

## Related packages

- [healthcheck](../core/README.md) — Core `HealthManager` and runtime-neutral checks
- [healthcheck-prometheus](../prometheus/README.md) — Prometheus text exporter

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/healthcheck-bun/skills/`:

- `healthcheck-bun` — `skills/healthcheck-bun/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
