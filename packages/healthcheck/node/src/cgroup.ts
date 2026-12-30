import { readFile } from "node:fs/promises";
import os from "node:os";

export interface ContainerMemorySnapshot {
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

export interface ContainerCpuSnapshot {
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

export interface ContainerResourceSnapshot {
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

export interface ContainerResourceOptions {
  root?: string
  platform?: string
  /**
   * Takes the limit of `process.constrainedMemory()` when the files give none, for example
   * in a nested cgroup. Default: `true` only without `root`.
   */
  processLimit?: boolean
}

const V1_UNLIMITED_MEMORY = 2 ** 60;

async function readText (
  path: string, warnings: string[]
): Promise<string | null> {
  try {
    return (await readFile(
      path, "utf8"
    )).trim();
  } catch (error) {
    const err = error as NodeJS.ErrnoException;

    if (err.code === "EACCES" || err.code === "EPERM") {
      warnings.push(`permission-denied:${path}`);
    }

    return null;
  }
}

function parsePositiveNumber (value: string | null): number | null {
  if (!value || value === "max") return null;

  const parsed = Number(value);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseV1Limit (value: string | null): number | null {
  const parsed = parsePositiveNumber(value);

  return parsed && parsed < V1_UNLIMITED_MEMORY ? parsed : null;
}

function ratio (
  current: number | null, limit: number | null
): number | null {
  return current !== null && limit !== null && limit > 0 ? current / limit : null;
}

function parseInactiveFile (
  memoryStat: string | null, field: "inactive_file" | "total_inactive_file"
): number {
  for (const line of memoryStat?.split("\n") ?? []) {
    const [
      name,
      value
    ] = line.trim().split(/\s+/);

    if (name === field) return parsePositiveNumber(value ?? null) ?? 0;
  }

  return 0;
}

function workingSet (
  currentBytes: number | null, inactiveFileBytes: number
): number | null {
  return currentBytes === null
    ? null
    : Math.max(
      0, currentBytes - inactiveFileBytes
    );
}

export function parseCpuList (value: string | null): number | null {
  if (!value) return null;

  let count = 0;

  for (const part of value.split(",")) {
    const trimmed = part.trim();

    if (!trimmed) continue;
    const [
      startRaw,
      endRaw
    ] = trimmed.split("-");
    const start = Number(startRaw);
    const end = endRaw === undefined ? start : Number(endRaw);

    if (!Number.isInteger(start) || !Number.isInteger(end) || end < start) {
      return null;
    }

    count += end - start + 1;
  }

  return count > 0 ? count : null;
}

function minFinite (values: Array<number | null>): number | null {
  const finite = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value > 0);

  return finite.length > 0 ? Math.min(...finite) : null;
}

function getAvailableParallelism (): number | null {
  return typeof os.availableParallelism === "function" ? os.availableParallelism() : null;
}

function getHostCpuCount (): number | null {
  const cpus = os.cpus();

  return cpus.length > 0 ? cpus.length : null;
}

function isCpuLimited (
  quotaCpus: number | null, cpusetCpus: number | null, hostCpuCount: number | null
): boolean {
  // A cpuset file exists without a limit too. It limits only when it leaves CPUs out.
  return quotaCpus !== null || (cpusetCpus !== null && hostCpuCount !== null && cpusetCpus < hostCpuCount);
}

function emptyMemory (source: string): ContainerMemorySnapshot {
  return {
    currentBytes: null,
    workingSetBytes: null,
    limitBytes: null,
    highBytes: null,
    swapCurrentBytes: null,
    swapLimitBytes: null,
    isLimited: false,
    usageRatio: null,
    source,
  };
}

function emptyCpu (source: string): ContainerCpuSnapshot {
  const availableParallelism = getAvailableParallelism();
  const hostCpuCount = getHostCpuCount();

  return {
    quotaMicros: null,
    periodMicros: null,
    quotaCpus: null,
    cpusetCpus: null,
    availableParallelism,
    hostCpuCount,
    effectiveCpuCount: minFinite([
      availableParallelism,
      hostCpuCount
    ]),
    isLimited: false,
    source,
  };
}

async function readCgroupV2 (
  root: string, warnings: string[]
): Promise<Pick<ContainerResourceSnapshot, "memory" | "cpu"> | null> {
  const [
    memoryCurrentRaw,
    memoryStatRaw,
    memoryMaxRaw,
    memoryHighRaw,
    swapCurrentRaw,
    swapMaxRaw,
    cpuMaxRaw,
    cpusetRaw
  ] = await Promise.all([
    readText(
      `${root}/memory.current`, warnings
    ),
    readText(
      `${root}/memory.stat`, warnings
    ),
    readText(
      `${root}/memory.max`, warnings
    ),
    readText(
      `${root}/memory.high`, warnings
    ),
    readText(
      `${root}/memory.swap.current`, warnings
    ),
    readText(
      `${root}/memory.swap.max`, warnings
    ),
    readText(
      `${root}/cpu.max`, warnings
    ),
    readText(
      `${root}/cpuset.cpus.effective`, warnings
    )
  ]);

  if (!memoryCurrentRaw && !memoryMaxRaw && !cpuMaxRaw && !cpusetRaw) {
    return null;
  }

  const currentBytes = parsePositiveNumber(memoryCurrentRaw);
  const workingSetBytes = workingSet(
    currentBytes, parseInactiveFile(
      memoryStatRaw, "inactive_file"
    )
  );
  const limitBytes = parsePositiveNumber(memoryMaxRaw);
  const cpusetCpus = parseCpuList(cpusetRaw);
  const cpuMaxParts = cpuMaxRaw?.split(/\s+/) ?? [];
  const quotaMicros = cpuMaxParts[0] === "max" ? null : parsePositiveNumber(cpuMaxParts[0] ?? null);
  const periodMicros = parsePositiveNumber(cpuMaxParts[1] ?? null);
  const quotaCpus = quotaMicros && periodMicros ? quotaMicros / periodMicros : null;
  const availableParallelism = getAvailableParallelism();
  const hostCpuCount = getHostCpuCount();

  return {
    memory: {
      currentBytes,
      workingSetBytes,
      limitBytes,
      highBytes: parsePositiveNumber(memoryHighRaw),
      swapCurrentBytes: parsePositiveNumber(swapCurrentRaw),
      swapLimitBytes: parsePositiveNumber(swapMaxRaw),
      isLimited: limitBytes !== null,
      usageRatio: ratio(
        workingSetBytes, limitBytes
      ),
      source: "cgroup-v2",
    },
    cpu: {
      quotaMicros,
      periodMicros,
      quotaCpus,
      cpusetCpus,
      availableParallelism,
      hostCpuCount,
      effectiveCpuCount: minFinite([
        quotaCpus,
        cpusetCpus,
        availableParallelism,
        hostCpuCount
      ]),
      isLimited: isCpuLimited(
        quotaCpus, cpusetCpus, hostCpuCount
      ),
      source: "cgroup-v2",
    },
  };
}

async function readCgroupV1 (
  root: string, warnings: string[]
): Promise<Pick<ContainerResourceSnapshot, "memory" | "cpu"> | null> {
  const [
    usageRaw,
    statRaw,
    limitRaw,
    quotaRaw,
    periodRaw,
    cpusetRaw
  ] = await Promise.all([
    readText(
      `${root}/memory/memory.usage_in_bytes`, warnings
    ),
    readText(
      `${root}/memory/memory.stat`, warnings
    ),
    readText(
      `${root}/memory/memory.limit_in_bytes`, warnings
    ),
    readText(
      `${root}/cpu/cpu.cfs_quota_us`, warnings
    ),
    readText(
      `${root}/cpu/cpu.cfs_period_us`, warnings
    ),
    readText(
      `${root}/cpuset/cpuset.cpus`, warnings
    )
  ]);

  if (!usageRaw && !limitRaw && !quotaRaw && !periodRaw && !cpusetRaw) {
    return null;
  }

  const currentBytes = parsePositiveNumber(usageRaw);
  const workingSetBytes = workingSet(
    currentBytes, parseInactiveFile(
      statRaw, "total_inactive_file"
    )
  );
  const limitBytes = parseV1Limit(limitRaw);
  const quotaNumber = Number(quotaRaw);
  const quotaMicros = Number.isFinite(quotaNumber) && quotaNumber > 0 ? quotaNumber : null;
  const periodMicros = parsePositiveNumber(periodRaw);
  const quotaCpus = quotaMicros && periodMicros ? quotaMicros / periodMicros : null;
  const cpusetCpus = parseCpuList(cpusetRaw);
  const availableParallelism = getAvailableParallelism();
  const hostCpuCount = getHostCpuCount();

  return {
    memory: {
      currentBytes,
      workingSetBytes,
      limitBytes,
      highBytes: null,
      swapCurrentBytes: null,
      swapLimitBytes: null,
      isLimited: limitBytes !== null,
      usageRatio: ratio(
        workingSetBytes, limitBytes
      ),
      source: "cgroup-v1",
    },
    cpu: {
      quotaMicros,
      periodMicros,
      quotaCpus,
      cpusetCpus,
      availableParallelism,
      hostCpuCount,
      effectiveCpuCount: minFinite([
        quotaCpus,
        cpusetCpus,
        availableParallelism,
        hostCpuCount
      ]),
      isLimited: isCpuLimited(
        quotaCpus, cpusetCpus, hostCpuCount
      ),
      source: "cgroup-v1",
    },
  };
}

function withoutIdleLimit (memory: ContainerMemorySnapshot): ContainerMemorySnapshot {
  return memory.limitBytes !== null && memory.limitBytes > os.totalmem()
    ? { ...memory, limitBytes: null, isLimited: false, usageRatio: null, }
    : memory;
}

/** "No limit" reads as 0 or as a number far above the memory of the host. Bun gives the memory of the host itself. */
function processLimitBytes (): number | null {
  const limitBytes = process.constrainedMemory?.() ?? 0;
  const hostBytes = os.totalmem();
  const isLimit = limitBytes > 0 && ("Bun" in globalThis ? limitBytes < hostBytes : limitBytes <= hostBytes);

  return isLimit ? limitBytes : null;
}

/** The files can describe another group than the one of this process, so its limit goes with its own usage. */
function withProcessLimit (memory: ContainerMemorySnapshot): ContainerMemorySnapshot {
  const limitBytes = processLimitBytes();

  if (memory.limitBytes !== null || limitBytes === null) return memory;

  const workingSetBytes = process.memoryUsage().rss;

  return {
    ...memory,
    workingSetBytes,
    limitBytes,
    isLimited: true,
    usageRatio: ratio(
      workingSetBytes, limitBytes
    ),
    source: "process",
  };
}

export async function readContainerResourceSnapshot (options: ContainerResourceOptions = {}): Promise<ContainerResourceSnapshot> {
  const root = options.root ?? "/sys/fs/cgroup";
  const platform = options.platform ?? process.platform;
  const processLimit = options.processLimit ?? options.root === undefined;
  const warnings: string[] = [];

  if (platform !== "linux") {
    return {
      detected: false,
      platform,
      cgroupVersion: null,
      isContainerLikely: null,
      memory: emptyMemory("none"),
      cpu: emptyCpu("os"),
      source: "os",
      confidence: "low",
      warnings,
    };
  }

  const v2 = await readCgroupV2(
    root, warnings
  );
  const files = v2 ?? await readCgroupV1(
    root, warnings
  );
  const fileMemory = files ? withoutIdleLimit(files.memory) : emptyMemory("none");
  const memory = processLimit ? withProcessLimit(fileMemory) : fileMemory;
  const cpu = files?.cpu ?? emptyCpu("os");
  const isContainerLikely = memory.isLimited || cpu.isLimited ? true : null;

  if (!files) {
    return {
      detected: false,
      platform,
      cgroupVersion: null,
      isContainerLikely,
      memory,
      cpu,
      source: "os",
      confidence: warnings.length > 0 ? "low" : "medium",
      warnings,
    };
  }

  return {
    detected: true,
    platform,
    cgroupVersion: v2 ? 2 : 1,
    isContainerLikely,
    memory,
    cpu,
    source: v2 ? "cgroup-v2" : "cgroup-v1",
    confidence: fileMemory.isLimited || cpu.isLimited ? "high" : "medium",
    warnings,
  };
}
