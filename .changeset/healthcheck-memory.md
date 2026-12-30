---
"@nexload-sdk/healthcheck": major
"@nexload-sdk/healthcheck-node": major
"@nexload-sdk/healthcheck-bun": major
---

Judge memory only against a real limit, and leave out the page cache.

| | Before | After |
| --- | --- | --- |
| `memoryCheck()` without a memory limit | compared the process with the host, or `degraded` for missing ratios | `ok`; `constrainedBytes`, `usedRatio` and `availableRatio` are `null` |
| `memoryCheck()` when the limit may not be read (Node.js) | compared with the host | `degraded` with `METRIC_UNAVAILABLE`; the snapshot has `limitUnknown: true` |
| `usageRatio` of `healthcheck-node` | `currentBytes / limitBytes`, with page cache | `workingSetBytes / limitBytes`, without the cache that the kernel can free at once |
| A limit above the memory of the host | counted as a limit | no limit |
| `cpu.isLimited` | `true` for every cpuset, also one with all CPUs of the host | `true` for a quota, or a cpuset that leaves CPUs out |
| `isContainerLikely` | `true` for every readable cgroup | `true` when a memory or CPU limit applies, else `null` |
| `confidence: "high"` | for every cpuset | for a memory or CPU limit in the files |
| `memoryCheck()` with `bunRuntimeAdapter()` | always `degraded`, ratios `null` | compares the process with the limit that Bun reports |

What to do:

- Set a memory limit on the container when `memoryCheck()` should judge something.
- Lower the thresholds of `containerResourceCheck({ memory: { usageRatio } })` if you raised them because of page cache.
- Use `nodeRuntimeAdapter()` in a container. `runtime: "auto"` sees only the memory of its own process.

New in `healthcheck-node`: `workingSetBytes`, the metrics `memoryWorkingSetBytes` and `container.memory.working_set_bytes`, and the limit of `process.constrainedMemory()` when the files give none, for example in a nested cgroup (`processLimit: false` turns it off). `nodeRuntimeAdapter()` takes the same options as `readContainerResourceSnapshot()`.

On Bun a limit that equals the memory of the host counts as no limit, because Bun reports the same number for both.
