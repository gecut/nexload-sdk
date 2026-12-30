# Cgroup contract

## Detection order

On Linux, `readContainerResourceSnapshot` checks cgroup v2 root files first: memory current/max/high/stat, swap current/max, `cpu.max`, and `cpuset.cpus.effective`. It then falls back to v1 memory/cpu/cpuset controller paths. Non-Linux returns without cgroup detection.

`root` and `platform` options are public testing seams. Keep real runtime paths as defaults. `processLimit` takes the limit of `process.constrainedMemory()` when the files give none, for example in a nested cgroup. It is on by default without `root`.

## Memory

`workingSetBytes` is `currentBytes` minus the inactive file cache of `memory.stat`, which the kernel can free at once. `usageRatio` is `workingSetBytes / limitBytes`. With `source: "process"` the working set is the RSS of this process, while `currentBytes` and `highBytes` stay the values of the files.

## Unlimited values

- v2 literal `max` means unlimited and maps to null.
- v1 memory limits at or above `2 ** 60` are treated as unlimited/null.
- v1 CPU quota at or below zero means unlimited/null.
- A memory limit above `os.totalmem()` never takes effect and maps to null.

Do not convert unlimited to zero or unhealthy. Current positive-number parsing maps numeric zero to null; do not document null as measured zero.

## CPU

CPU quota equals quota divided by period. Preserve fractional results such as `50000 / 100000 = 0.5`.

`parseCpuList` handles comma-separated CPUs and ranges. Cpuset count, quota CPUs, runtime available parallelism, and host logical CPU count are candidates. Effective CPU is the minimum positive finite candidate.

## Evidence

Snapshot fields include cgroup version, detected/likely hints, source, confidence, and warnings. `isContainerLikely` is `true` when a memory or CPU limit applies, else `null`. `cpu.isLimited` is `true` only for a quota or cpuset below the CPUs of the host. `detected` or `isContainerLikely` indicates evidence, not certainty that the workload runs inside Docker/Kubernetes.

Permission errors add `permission-denied:<path>` warnings. Missing files are silent and permit fallback. Preserve these distinctions for diagnosis. Warnings do not automatically lower confidence: the detector reports high confidence when the files hold a limiting memory or CPU value, even if another path produced a warning. Files without a limit give medium confidence, also when the limit comes from the process. Linux without cgroup files gives medium, or low with a warning. Another platform gives low.

`nodeRuntimeAdapter(options)` reads the same snapshot, so its memory follows these rules. Its `totalBytes` is the limit, or `os.totalmem()` for information; no ratio is computed from the host memory. `limitUnknown` is `true` when the limit file may not be read and the process gives no limit either.
