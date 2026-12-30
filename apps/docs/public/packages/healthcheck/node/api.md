# API Reference & Compatibility

Public API symbol reference, functions, and compatibility matrix for Healthcheck Node.

**Topic:** api
**Package:** `@nexload-sdk/healthcheck-node` v3.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/node/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `containerMetricsCollector`

```ts
containerMetricsCollector(options?: ContainerResourceOptions & { scopes?: readonly HealthScope[]; }) => MetricCollectorDefinition<"container.metrics">
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public function exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/index.ts#L153)

### `containerResourceCheck`

```ts
containerResourceCheck(options?: ContainerResourceOptions & { scopes?: readonly HealthScope[]; memory?: { usageRatio?: { degraded: number; unhealthy: number; }; }; critical?: boolean | Partial<Record<HealthScope, boolean>>; }) => HealthCheckDefinition<"container.resources">
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public function exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/index.ts#L86)

### `dnsCheck`

```ts
dnsCheck(name: string, options: { hostname: string; recordType?: "A" | "AAAA" | "CNAME" | "TXT" | "MX"; scopes?: readonly HealthScope[]; critical?: boolean | Partial<Record<HealthScope, boolean>>; timeoutMs?: number; }) => HealthCheckDefinition<string>
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public function exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/network.ts#L80)

### `nodeRuntimeAdapter`

```ts
nodeRuntimeAdapter(options?: ContainerResourceOptions) => RuntimeAdapter
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public function exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/index.ts#L59)

### `parseCpuList`

```ts
parseCpuList(value: string | null) => number | null
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public function exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/cgroup.ts#L122)

### `processMetricsCollector`

```ts
processMetricsCollector(options?: { scopes?: readonly HealthScope[]; }) => MetricCollectorDefinition<"process.metrics">
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public function exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/index.ts#L128)

### `readContainerResourceSnapshot`

```ts
readContainerResourceSnapshot(options?: ContainerResourceOptions) => Promise<ContainerResourceSnapshot>
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public function exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/cgroup.ts#L418)

### `tcpCheck`

```ts
tcpCheck(name: string, options: { host: string; port: number; scopes?: readonly HealthScope[]; critical?: boolean | Partial<Record<HealthScope, boolean>>; timeoutMs?: number; }) => HealthCheckDefinition<string>
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public function exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/network.ts#L13)

## Interfaces

### `ContainerCpuSnapshot`

```ts
interface ContainerCpuSnapshot {
  quotaMicros: number | null
  periodMicros: number | null
  quotaCpus: number | null
  cpusetCpus: number | null
  availableParallelism: number | null
  hostCpuCount: number | null
  effectiveCpuCount: number | null
  isLimited: boolean
  source: string
}
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public interface exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/cgroup.ts#L23)

### `ContainerMemorySnapshot`

```ts
interface ContainerMemorySnapshot {
  /** Usage of the group that the files describe, with its page cache. */
  currentBytes: number | null
  /**
   * Usage without the page cache that the kernel can free at once. With `source: "process"`
   * it is the resident memory (RSS) of this process, not the usage of the group.
   */
  workingSetBytes: number | null
  /** `null` without a limit, and for a limit above the memory of the host: that one never takes effect. */
  limitBytes: number | null
  highBytes: number | null
  swapCurrentBytes: number | null
  swapLimitBytes: number | null
  isLimited: boolean
  /** `workingSetBytes / limitBytes`. `null` without a limit. */
  usageRatio: number | null
  source: string
}
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public interface exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/cgroup.ts#L4)

### `ContainerResourceOptions`

```ts
interface ContainerResourceOptions {
  root?: string
  platform?: string
  /**
   * Takes the limit of `process.constrainedMemory()` when the files give none, for example
   * in a nested cgroup. Default: `true` only without `root`.
   */
  processLimit?: boolean
}
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public interface exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/cgroup.ts#L47)

### `ContainerResourceSnapshot`

```ts
interface ContainerResourceSnapshot {
  detected: boolean
  platform: string
  cgroupVersion: 1 | 2 | null
  isContainerLikely: boolean | null
  memory: ContainerMemorySnapshot
  cpu: ContainerCpuSnapshot
  source: "cgroup-v2" | "cgroup-v1" | "node" | "os" | "none"
  confidence: "high" | "medium" | "low"
  warnings: string[]
}
```

**Exported from:** `@nexload-sdk/healthcheck-node`

Public interface exported by @nexload-sdk/healthcheck-node.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/node/src/cgroup.ts#L35)

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Node.js** | `>=22.12.0` | Tested on Node 22 and 24 |
| **Linux Cgroups** | v1 & v2 | Verified in Docker & Kubernetes |
| **Module Format** | ESM only | Native ECMAScript Modules |
| **Side Effects** | `false` | Fully tree-shakeable |
