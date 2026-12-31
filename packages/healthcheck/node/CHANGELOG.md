# @nexload-sdk/healthcheck-node

## 4.0.0

### Major Changes

- 4ef0e3e: Release what a dependency check opens, and count documents only when asked.

  |                                                                                              | Before                                          | After                                                            |
  | -------------------------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
  | `payloadHealthCheck` without `expectedMinDocuments`                                          | counted the collection on each run              | sends `pagination: false`; the metric `totalDocs` is `null`      |
  | `httpCheck` with an `expectedStatus` that accepts 301, 302, 303, 307 or 308, also in a range | followed the redirect and never saw that status | does not follow it; `redirect: "follow"` brings the old way back |
  | A `validateBody` that throws                                                                 | `HEALTHCHECK_DEPENDENCY_UNAVAILABLE`            | `HTTP_BODY_MISMATCH` with the cause                              |
  | `responseBytes`                                                                              | characters                                      | bytes                                                            |

  New options: `critical` for `httpCheck`, `tcpCheck`, `dnsCheck` and `payloadHealthCheck`, `redirect` for `httpCheck`, and `name` for `payloadHealthCheck`. Names are unique in a manager, so a second Payload check needs its own.

  `httpCheck` gives up a body that it does not read, so probes do not collect open connections. `dnsCheck` cancels its query at the time limit and no longer holds the process, and `tcpCheck` opens no socket after an abort.

- 4ef0e3e: Judge memory only against a real limit, and leave out the page cache.

  |                                                          | Before                                                               | After                                                                              |
  | -------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
  | `memoryCheck()` without a memory limit                   | compared the process with the host, or `degraded` for missing ratios | `ok`; `constrainedBytes`, `usedRatio` and `availableRatio` are `null`              |
  | `memoryCheck()` when the limit may not be read (Node.js) | compared with the host                                               | `degraded` with `METRIC_UNAVAILABLE`; the snapshot has `limitUnknown: true`        |
  | `usageRatio` of `healthcheck-node`                       | `currentBytes / limitBytes`, with page cache                         | `workingSetBytes / limitBytes`, without the cache that the kernel can free at once |
  | A limit above the memory of the host                     | counted as a limit                                                   | no limit                                                                           |
  | `cpu.isLimited`                                          | `true` for every cpuset, also one with all CPUs of the host          | `true` for a quota, or a cpuset that leaves CPUs out                               |
  | `isContainerLikely`                                      | `true` for every readable cgroup                                     | `true` when a memory or CPU limit applies, else `null`                             |
  | `confidence: "high"`                                     | for every cpuset                                                     | for a memory or CPU limit in the files                                             |
  | `memoryCheck()` with `bunRuntimeAdapter()`               | always `degraded`, ratios `null`                                     | compares the process with the limit that Bun reports                               |

  What to do:

  - Set a memory limit on the container when `memoryCheck()` should judge something.
  - Lower the thresholds of `containerResourceCheck({ memory: { usageRatio } })` if you raised them because of page cache.
  - Use `nodeRuntimeAdapter()` in a container. `runtime: "auto"` sees only the memory of its own process.

  New in `healthcheck-node`: `workingSetBytes`, the metrics `memoryWorkingSetBytes` and `container.memory.working_set_bytes`, and the limit of `process.constrainedMemory()` when the files give none, for example in a nested cgroup (`processLimit: false` turns it off). `nodeRuntimeAdapter()` takes the same options as `readContainerResourceSnapshot()`.

  On Bun a limit that equals the memory of the host counts as no limit, because Bun reports the same number for both.

- 4ef0e3e: Listen to process signals only when the app asks for it.

  Before, a manager with the Node adapter listened to `SIGTERM` and `SIGINT` on its own:

  ```ts
  createHealthManager({
    service: { name: "api" },
    runtime: nodeRuntimeAdapter(),
    checks: [shutdownCheck()],
  });
  ```

  After, name the signals:

  ```ts
  createHealthManager({
    service: { name: "api" },
    runtime: nodeRuntimeAdapter(),
    shutdownSignals: ["SIGTERM", "SIGINT"],
    checks: [shutdownCheck()],
  });
  ```

  Without the option, readiness stays `ok` during a shutdown unless the app calls `health.setShutdownState(true)`.

  - The listener of the old version kept a process without another listener alive after `SIGTERM`. Now the signal ends such a process as usual. An app or library with its own listener owns the exit and the drain.
  - The first arrival of a signal ends its tracking. `setShutdownState(false)` resets the state and does not start the tracking again.
  - One handler per signal serves all managers of a process, so many managers or a hot reload do not add listeners.
  - The option throws `HEALTHCHECK_INVALID_CONFIG` with a runtime that has no `onShutdown` (`"auto"`, `bunRuntimeAdapter()`), and for a name that the process cannot listen to.
  - If you call `nodeRuntimeAdapter().onShutdown()` yourself, keep the function that it returns: the callback is dropped when nothing holds it.

- 0c0011f: Ship ES modules only. The CommonJS builds are gone.

  |                                      | Before                                                        | After                                                                                                                |
  | ------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | Files                                | `dist/index.mjs` and `dist/index.cjs`                         | `dist/index.js`                                                                                                      |
  | `require("@nexload-sdk/logger")`     | loads the CommonJS build                                      | loads the ES module, on Node.js 22.12 or later                                                                       |
  | Node.js                              | not stated; `persian` `>=20`, `payload-revalidate` `>=20.9.0` | `>=22.12.0`; `healthcheck-payload`, `payload-hooks` and `payload-revalidate` `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
  | `zod` for `@nexload-sdk/persian/zod` | `>=4.1.0 <5.0.0`                                              | `>=4.6.0 <5.0.0`                                                                                                     |

  What to do:

  - Update the Node.js image. An `import` needs no other change, and neither does a `require()` of an entry point.
  - A path into `dist`, for example in a bundler alias or a patch file, now ends in `.js`. Prefer the entry points of the package.
  - A tool that cannot load an ES module with `require()`, for example Jest without its ES module mode, needs a setting that transforms or imports these packages.
  - TypeScript reads the types under `moduleResolution` `Bundler`, `Node16` or `NodeNext`. The packages have no `main` and no top-level `types` any more, so the old `node` resolution does not find them.

  The declarations now resolve under NodeNext, for `import` and for `require()`. Entry points of one package share their code, so their module state exists once, and the packages are marked free of side effects, so a bundler drops an import that you do not use. The packages no longer ship declaration maps, which pointed to sources that are not in the package.

### Patch Changes

- Updated dependencies [4ef0e3e]
- Updated dependencies [4ef0e3e]
- Updated dependencies [4ef0e3e]
- Updated dependencies [4ef0e3e]
- Updated dependencies [4ef0e3e]
- Updated dependencies [0c0011f]
  - @nexload-sdk/healthcheck@6.0.0

## 3.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/healthcheck@5.1.0

## 3.0.1

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
  - @nexload-sdk/healthcheck@5.0.0

## 3.0.0

### Major Changes

- a924230: Release a new major across the healthcheck family. `@nexload-sdk/healthcheck` re-exports `core/types` with `export type *`, so its types can no longer be imported as values; imports were reordered for the modernized ESLint config. No runtime behavior changes.

### Patch Changes

- Updated dependencies [a924230]
  - @nexload-sdk/healthcheck@5.0.0

## 2.1.0

### Minor Changes

- df4443b: republish

### Patch Changes

- Updated dependencies [df4443b]
  - @nexload-sdk/healthcheck@4.1.0

## 2.0.1

### Patch Changes

- Updated dependencies [ad1d0c5]
  - @nexload-sdk/healthcheck@4.0.1

## 2.0.0

### Major Changes

- 3dd0f8c: Rebuild HealthCheck Package

### Patch Changes

- Updated dependencies [3dd0f8c]
  - @nexload-sdk/healthcheck@4.0.0
