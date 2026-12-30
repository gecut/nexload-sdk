import os from "node:os";
import process from "node:process";

import type {
  HealthCheckDefinition,
  HealthCheckRunResult,
  HealthMetric,
  HealthScope,
  RuntimeAdapter,
  RuntimeCpuSnapshot,
  RuntimeMemorySnapshot
} from "@nexload-sdk/healthcheck";

import { defineHealthCheck, defineMetricCollector } from "@nexload-sdk/healthcheck";

import type { ContainerResourceOptions } from "./cgroup.js";

import { readContainerResourceSnapshot } from "./cgroup.js";
import { onSignals } from "./signals.js";

export * from "./cgroup.js";
export * from "./network.js";

function finitePositive (value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

const MEMORY_LIMIT_FILE = /^permission-denied:.*\/memory\.(?:max|limit_in_bytes)$/;

async function nodeMemory (options: ContainerResourceOptions): Promise<RuntimeMemorySnapshot> {
  const memory = process.memoryUsage();
  const { memory: container, warnings, } = await readContainerResourceSnapshot(options);
  const constrainedBytes = container.limitBytes;
  const usedBytes = container.workingSetBytes ?? memory.rss;
  const availableBytes = constrainedBytes === null
    ? finitePositive(process.availableMemory?.())
    : Math.max(
      0, constrainedBytes - usedBytes
    );

  return {
    rssBytes: memory.rss,
    heapTotalBytes: memory.heapTotal,
    heapUsedBytes: memory.heapUsed,
    externalBytes: memory.external,
    arrayBuffersBytes: memory.arrayBuffers,
    constrainedBytes,
    limitUnknown: constrainedBytes === null && warnings.some((warning) => MEMORY_LIMIT_FILE.test(warning)),
    availableBytes,
    totalBytes: constrainedBytes ?? os.totalmem(),
    usedRatio: constrainedBytes === null ? null : usedBytes / constrainedBytes,
    availableRatio: constrainedBytes === null || availableBytes === null ? null : availableBytes / constrainedBytes,
    source: container.source !== "none" ? container.source : "process",
  };
}

export function nodeRuntimeAdapter (options: ContainerResourceOptions = {}): RuntimeAdapter {
  return {
    name: "node",
    now: () => performance.now(),
    uptimeSeconds: () => process.uptime(),
    getRuntimeInfo: () => ({
      name: "node",
      version: process.version,
      platform: process.platform,
      arch: process.arch,
      pid: process.pid,
    }),
    getMemory: () => nodeMemory(options),
    getCpu (previous?: RuntimeCpuSnapshot): RuntimeCpuSnapshot {
      const { userMicros: user = null, systemMicros: system = null, } = previous ?? {};
      const usage = process.cpuUsage(user === null || system === null ? undefined : { user, system, });

      return {
        userMicros: usage.user,
        systemMicros: usage.system,
        availableParallelism: typeof os.availableParallelism === "function" ? os.availableParallelism() : os.cpus().length,
      };
    },
    onShutdown: onSignals,
  };
}

export function containerResourceCheck (options: ContainerResourceOptions & {
  scopes?: readonly HealthScope[]
  memory?: { usageRatio?: { degraded: number, unhealthy: number } }
  critical?: boolean | Partial<Record<HealthScope, boolean>>
} = {}): HealthCheckDefinition<"container.resources"> {
  return defineHealthCheck({
    name: "container.resources",
    scopes: options.scopes ?? ["diagnostics"],
    critical: options.critical ?? false,
    async run (): Promise<HealthCheckRunResult> {
      const snapshot = await readContainerResourceSnapshot(options);
      const usageRatio = snapshot.memory.usageRatio;
      const thresholds = options.memory?.usageRatio;
      const status = thresholds && usageRatio !== null
        ? usageRatio >= thresholds.unhealthy
          ? "unhealthy"
          : usageRatio >= thresholds.degraded
            ? "degraded"
            : "ok"
        : snapshot.confidence === "low"
          ? "degraded"
          : "ok";

      return {
        status,
        metrics: {
          detected: snapshot.detected,
          cgroupVersion: snapshot.cgroupVersion,
          memoryCurrentBytes: snapshot.memory.currentBytes,
          memoryWorkingSetBytes: snapshot.memory.workingSetBytes,
          memoryLimitBytes: snapshot.memory.limitBytes,
          memoryUsageRatio: snapshot.memory.usageRatio,
          cpuQuotaCpus: snapshot.cpu.quotaCpus,
          cpuEffectiveCpus: snapshot.cpu.effectiveCpuCount,
          cpuCpusetCpus: snapshot.cpu.cpusetCpus,
        },
        details: { ...snapshot, },
      };
    },
  });
}

export function processMetricsCollector (options: { scopes?: readonly HealthScope[] } = {}) {
  return defineMetricCollector({
    name: "process.metrics",
    scopes: options.scopes ?? ["diagnostics"],
    collect () {
      const memory = process.memoryUsage();
      const usage = process.cpuUsage();
      const resource = process.resourceUsage();
      const metrics: HealthMetric[] = [
        { name: "process.pid", value: process.pid, type: "gauge", },
        { name: "process.memory.rss_bytes", value: memory.rss, unit: "bytes", type: "gauge", },
        { name: "process.memory.heap_total_bytes", value: memory.heapTotal, unit: "bytes", type: "gauge", },
        { name: "process.memory.heap_used_bytes", value: memory.heapUsed, unit: "bytes", type: "gauge", },
        { name: "process.cpu.user_seconds_total", value: usage.user / 1_000_000, unit: "seconds", type: "counter", },
        { name: "process.cpu.system_seconds_total", value: usage.system / 1_000_000, unit: "seconds", type: "counter", },
        { name: "process.resource.max_rss_bytes", value: resource.maxRSS * 1024, unit: "bytes", type: "gauge", },
        { name: "process.resource.fs_read_total", value: resource.fsRead, unit: "count", type: "counter", },
        { name: "process.resource.fs_write_total", value: resource.fsWrite, unit: "count", type: "counter", }
      ];

      return { metrics, };
    },
  });
}

export function containerMetricsCollector (options: ContainerResourceOptions & { scopes?: readonly HealthScope[] } = {}) {
  return defineMetricCollector({
    name: "container.metrics",
    scopes: options.scopes ?? ["diagnostics"],
    async collect () {
      const snapshot = await readContainerResourceSnapshot(options);

      return {
        metrics: [
          { name: "container.detected", value: snapshot.detected, type: "gauge", },
          { name: "container.cgroup.version", value: snapshot.cgroupVersion, type: "gauge", },
          { name: "container.memory.current_bytes", value: snapshot.memory.currentBytes, unit: "bytes", type: "gauge", },
          { name: "container.memory.working_set_bytes", value: snapshot.memory.workingSetBytes, unit: "bytes", type: "gauge", },
          { name: "container.memory.limit_bytes", value: snapshot.memory.limitBytes, unit: "bytes", type: "gauge", },
          { name: "container.memory.usage_ratio", value: snapshot.memory.usageRatio, unit: "ratio", type: "gauge", },
          { name: "container.cpu.quota_cpus", value: snapshot.cpu.quotaCpus, unit: "count", type: "gauge", },
          { name: "container.cpu.effective_cpus", value: snapshot.cpu.effectiveCpuCount, unit: "count", type: "gauge", },
          { name: "container.cpu.cpuset_cpus", value: snapshot.cpu.cpusetCpus, unit: "count", type: "gauge", }
        ],
        resources: { container: snapshot, },
      };
    },
  });
}
