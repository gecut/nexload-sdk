# @nexload-sdk/healthcheck-node

**Node.js runtime adapter, cgroup v1/v2 container probes, TCP, and DNS checks for `@nexload-sdk/healthcheck`.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/healthcheck/node/) · [API reference](https://gecut.github.io/nexload-sdk/packages/healthcheck/node/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/healthcheck-node)](https://www.npmjs.com/package/@nexload-sdk/healthcheck-node)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node](https://img.shields.io/badge/runtime-Node-lightgrey.svg)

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

`@nexload-sdk/healthcheck-node` supplies Node.js-specific runtime telemetry, Linux cgroup v1/v2 container resource detection, and network reachability checks (`tcpCheck`, `dnsCheck`) for `@nexload-sdk/healthcheck`. It solves `os.totalmem()` reporting host memory instead of container limits inside Docker/Kubernetes and removes heavy native dependencies like `ping` or `systeminformation`. It is for Node.js services and Next.js Node runtime apps.

What it is not:

- Not an HTTP server or Next.js route handler (use `@nexload-sdk/healthcheck-next`).
- Not a standalone process manager.
- Not compatible with browser or Edge runtimes (uses `node:net`, `node:dns/promises`, `node:fs/promises`, `node:os`, `node:process`).

## Philosophy

- **Container-first resource detection:** Reads cgroup v2 and v1 files and preserves fractional CPU quotas like `0.5`. When the files give no memory limit, it takes the one of `process.constrainedMemory()`.
- **No limit is not a failure:** Without a memory limit the ratios are `null` and `memoryCheck()` is `ok`.
- **Zero external dependencies:** Uses built-in `node:*` modules only.
- **Readiness vs. diagnostics separation:** `tcpCheck` and `dnsCheck` target `readiness` (critical), while `containerResourceCheck`, `processMetricsCollector`, and `containerMetricsCollector` default to `diagnostics`.

## Install

```bash
pnpm add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-node
# or
npm install @nexload-sdk/healthcheck @nexload-sdk/healthcheck-node
# or
yarn add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-node
# or
bun add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-node
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| *(none)* | — | No peer dependencies (`@nexload-sdk/healthcheck` is a direct dependency) |

## Quick start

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
  collectors: [processMetricsCollector(), containerMetricsCollector()],
});
```

## Usage

### Container memory

`readContainerResourceSnapshot()`, `containerResourceCheck()` and the memory of `nodeRuntimeAdapter()` use the same values:

- `workingSetBytes` is the usage without the page cache that the kernel can free at once. `usageRatio` is `workingSetBytes / limitBytes`, so a container that reads many files does not look full. `currentBytes` still has the page cache.
- `limitBytes` is `null` without a limit, and for a limit above the memory of the host, which never takes effect.
- When the files give no limit, for example in a nested cgroup, the limit of `process.constrainedMemory()` is used with the resident memory of this process, and `source` is `"process"`. `processLimit: false` turns this off. On Bun, which reports the memory of the host when there is no limit, a limit of that size counts as none.
- When the process may not read the limit file, `memoryCheck()` is `degraded` with `METRIC_UNAVAILABLE`.

`runtime: "auto"` sees only the memory of its own process. Use `nodeRuntimeAdapter()` in a container that runs more than one.

`totalBytes` of the adapter is the limit, or the memory of the host when there is none. It is for information: no ratio is computed from the host memory.

### Shutdown signals

```ts
import { createHealthManager, shutdownCheck } from "@nexload-sdk/healthcheck";
import { nodeRuntimeAdapter } from "@nexload-sdk/healthcheck-node";

export const health = createHealthManager({
  service: { name: "api" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM"],
  checks: [shutdownCheck()],
});

// Your own listener owns the exit. Without one the signal ends the process at once, also a second one.
process.on("SIGTERM", () => {
  // Readiness answers 503 now. Close after the load balancer has seen it.
  setTimeout(() => process.exit(0), 10_000);
});
```

- A process with workers, callbacks or a database closes them in one order: see [Shutdown order](../../../docs/architecture/SHUTDOWN.md).
- One handler per signal serves every manager of the process. It leaves when the signal arrives, before the other listeners run, and gives the signal back only when no other listener is there.
- The first arrival ends the tracking of that signal. `setShutdownState(false)` does not start it again.
- `SIGKILL`, `SIGSTOP` and names that the platform does not know throw `HEALTHCHECK_INVALID_CONFIG`.
- When you call `nodeRuntimeAdapter().onShutdown()` yourself, keep the function that it returns. It ends the tracking, and the callback is dropped when nothing holds that function.
- Do not add a listener with `prependOnceListener` after the manager: it runs first and is gone when the handler looks for other listeners, so the process ends at once.
- Node.js as process 1 of a container ignores a signal without a listener, with and without this package. Use an init such as `docker run --init`, or add your own listener.

### TCP and DNS reachability checks

```ts
import { dnsCheck, tcpCheck } from "@nexload-sdk/healthcheck-node";

const dbTcp = tcpCheck("postgres-tcp", {
  host: "postgres",
  port: 5432,
  timeoutMs: 2000,
});

const apiDns = dnsCheck("api-dns", {
  hostname: "api.internal",
  recordType: "A",
  timeoutMs: 1500,
});
```

### Container resource thresholds

```ts
import { containerResourceCheck } from "@nexload-sdk/healthcheck-node";

const containerCheck = containerResourceCheck({
  scopes: ["diagnostics"],
  memory: {
    usageRatio: { degraded: 0.8, unhealthy: 0.95 },
  },
});
```

## API

### Root entry (`@nexload-sdk/healthcheck-node`)

| Export | Kind | Summary |
| --- | --- | --- |
| `nodeRuntimeAdapter` | `function` | `RuntimeAdapter` using `process`, `os`, and cgroup snapshots |
| `containerResourceCheck` | `function` | Health check reporting cgroup memory and CPU limits |
| `processMetricsCollector` | `function` | Collector emitting `process.*` RSS, heap, CPU, and FS metrics |
| `containerMetricsCollector` | `function` | Collector emitting `container.*` cgroup metrics |
| `tcpCheck` | `function` | TCP socket connection probe (`HEALTH_ERROR_CODES.TCP_CONNECT_FAILED`) |
| `dnsCheck` | `function` | DNS resolution probe (`HEALTH_ERROR_CODES.DNS_RESOLVE_FAILED`) |
| `readContainerResourceSnapshot`, `ContainerResourceOptions`, etc. | `function` / `type` | Re-exported cgroup resource helpers and types from `./cgroup` |

## Configuration

| Function | Option | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `containerResourceCheck` | `scopes` | `readonly HealthScope[]` | `["diagnostics"]` | Scopes where the check runs |
| `containerResourceCheck` | `critical` | `boolean \| Partial<Record<HealthScope, boolean>>` | `false` | Whether a failure makes the report `unhealthy` |
| `containerResourceCheck` | `memory.usageRatio` | `{ degraded: number; unhealthy: number }` | `undefined` | Optional memory usage ratio thresholds |
| `nodeRuntimeAdapter`, `readContainerResourceSnapshot`, `containerResourceCheck`, `containerMetricsCollector` | `root`, `platform`, `processLimit` | `string`, `string`, `boolean` | `"/sys/fs/cgroup"`, `process.platform`, `true` without `root` | Where the limits come from. `root` and `platform` are for tests |
| `tcpCheck` | `host`, `port`, `timeoutMs`, `scopes`, `critical` | `string`, `number`, `number`, `HealthScope[]`, `boolean` or per scope | `scopes: ["readiness"]`, `critical: { readiness: true, diagnostics: false }` | Target host/port and probe timeout |
| `dnsCheck` | `hostname`, `recordType`, `timeoutMs`, `scopes`, `critical` | `string`, `"A" \| "AAAA" \| "CNAME" \| "TXT" \| "MX"`, `number`, `HealthScope[]`, `boolean` or per scope | `recordType: "A"`, `scopes: ["readiness"]`, `critical` as `tcpCheck` | Hostname and DNS record type to resolve |

## Runtime and compatibility

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `>=22.12.0`.
- **Runtime:** Node.js only (`node:dns/promises`, `node:net`, `node:fs/promises`, `node:os`, `node:process`, and Linux `/sys/fs/cgroup` reads).

## Caveats

> [!WARNING]
> Do not expose `containerResourceCheck`, `processMetricsCollector`, or `containerMetricsCollector` on public unauthenticated endpoints; they reveal process PID (`processMetricsCollector`), platform, cgroup file paths, and container limits. `runtimeInfoCheck` with `nodeRuntimeAdapter` also exposes architecture and PID.

> [!NOTE]
> On non-Linux hosts, the container snapshot reports `detected: false`, null memory limits, and low confidence; `containerResourceCheck` reports degraded. On Linux without readable cgroup files, confidence is medium, or low when warnings occur.

> [!NOTE]
> At the time limit `tcpCheck` closes its socket and `dnsCheck` cancels its query. `tcpCheck` with a host name uses the lookup of the system, which cannot be cancelled: a silent DNS server can hold the process until that lookup ends.

## Related packages

- [healthcheck](../core/README.md) — Core `HealthManager` and runtime-neutral checks
- [healthcheck-next](../next/README.md) — Next.js App Router route factories
- [healthcheck-prometheus](../prometheus/README.md) — Prometheus text exporter for collector metrics

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/healthcheck-node/skills/`:

- `healthcheck-container-resources` — `skills/healthcheck-container-resources/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
