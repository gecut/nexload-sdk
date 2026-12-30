import type {
  RuntimeAdapter,
  RuntimeIdentity,
  RuntimeMemorySnapshot
} from "./types.js";

type ProcessLike = {
  version?: string
  versions?: Record<string, string | undefined>
  platform?: string
  arch?: string
  pid?: number
  uptime?: () => number
  memoryUsage?: (() => {
    rss: number
    heapTotal: number
    heapUsed: number
    external: number
    arrayBuffers?: number
  }) & { rss?: () => number }
  constrainedMemory?: () => number
  availableMemory?: () => number
  getBuiltinModule?: (id: "node:os") => { totalmem?: () => number } | undefined
};

type BunLike = {
  version?: string
  revision?: string
};

/** cgroup reports "no limit" as a number close to 2 ** 63 or 2 ** 64. */
const UNLIMITED_BYTES = 2 ** 60;

function getProcess (): ProcessLike | undefined {
  return (globalThis as typeof globalThis & { process?: ProcessLike }).process;
}

function getBun (): BunLike | undefined {
  return (globalThis as typeof globalThis & { Bun?: BunLike }).Bun;
}

function now (): number {
  return globalThis.performance?.now?.() ?? Date.now();
}

function finitePositive (value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function runtimeInfo (): RuntimeIdentity {
  const bun = getBun();
  const processLike = getProcess();

  if (bun) {
    return {
      name: "bun",
      version: bun.version,
      revision: bun.revision,
      platform: processLike?.platform,
      arch: processLike?.arch,
      pid: processLike?.pid,
    };
  }

  if (processLike?.versions?.node) {
    return {
      name: "node",
      version: processLike.version,
      platform: processLike.platform,
      arch: processLike.arch,
      pid: processLike.pid,
    };
  }

  return { name: "unknown", };
}

function memoryLimit (processLike: ProcessLike | undefined): number | null {
  const limitBytes = finitePositive(processLike?.constrainedMemory?.());

  if (limitBytes === null || limitBytes >= UNLIMITED_BYTES) return null;
  if (!getBun()) return limitBytes;

  // Without a limit Bun gives the memory of the host.
  const hostBytes = finitePositive(processLike?.getBuiltinModule?.("node:os")?.totalmem?.());

  return hostBytes !== null && limitBytes >= hostBytes ? null : limitBytes;
}

function memorySnapshot (): RuntimeMemorySnapshot {
  const processLike = getProcess();
  const memory = processLike?.memoryUsage?.();
  const constrainedBytes = memoryLimit(processLike);
  const rssBytes = finitePositive(memory?.rss);
  let availableBytes: number | null = null;

  if (constrainedBytes === null) {
    availableBytes = finitePositive(processLike?.availableMemory?.());
  } else if (rssBytes !== null) {
    // Not availableMemory(): it counts page cache that the kernel can free as used.
    availableBytes = Math.max(
      0, constrainedBytes - rssBytes
    );
  }

  return {
    rssBytes,
    heapTotalBytes: finitePositive(memory?.heapTotal),
    heapUsedBytes: finitePositive(memory?.heapUsed),
    externalBytes: finitePositive(memory?.external),
    arrayBuffersBytes: finitePositive(memory?.arrayBuffers),
    constrainedBytes,
    availableBytes,
    totalBytes: constrainedBytes,
    usedRatio: constrainedBytes !== null && rssBytes !== null ? rssBytes / constrainedBytes : null,
    availableRatio: constrainedBytes !== null && availableBytes !== null ? availableBytes / constrainedBytes : null,
    source: constrainedBytes ? "process" : memory ? "process-memory" : "none",
  };
}

export function genericRuntimeAdapter (): RuntimeAdapter {
  return {
    name: runtimeInfo().name,
    now,
    uptimeSeconds () {
      return finitePositive(getProcess()?.uptime?.());
    },
    getRuntimeInfo: runtimeInfo,
    getMemory: memorySnapshot,
  };
}

export function autoRuntimeAdapter (): RuntimeAdapter {
  return genericRuntimeAdapter();
}
