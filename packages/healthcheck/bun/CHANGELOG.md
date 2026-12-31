# @nexload-sdk/healthcheck-bun

## 4.0.0

### Major Changes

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

- 4ef0e3e: Serve health and metrics routes from the core on any framework, at request time.

  The new entry `@nexload-sdk/healthcheck/http` has `createHealthRoute` and `createMetricsRoute`. Both return `{ GET, HEAD }`, from `Request` to `Response`. `healthcheck-bun` re-exports them for `Bun.serve({ routes })`, and `createNextHealthRoute` is `createHealthRoute`.

  Next.js: a route reads the request before it runs a check, so `next build` runs no check and stores no answer. It needs no segment config, and with `cacheComponents` Next.js 16 refuses it. Before:

  ```ts
  export const runtime = "nodejs";
  export const dynamic = "force-dynamic";
  export const revalidate = 0;
  export const fetchCache = "force-no-store";

  export const { GET, HEAD } = createNextHealthRoute(health, {
    scope: "readiness",
  });
  ```

  After:

  ```ts
  export const { GET, HEAD } = createNextHealthRoute(health, {
    scope: "readiness",
  });
  ```

  | `healthcheck-next`                                       | Before                                    | After                                                         |
  | -------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------- |
  | `bearerToken`                                            | `Authorization: <token>` was accepted too | only `Authorization: Bearer <token>`                          |
  | `allowCidrs` with a malformed range, such as `10.0.0.0/` | accepted                                  | throws `HEALTHCHECK_INVALID_CONFIG` when the route is created |
  | `headers` with `cache-control`                           | replaced the header                       | the header stays `no-store, max-age=0`                        |
  | Strict policy and a failed optional check                | 503                                       | 200                                                           |
  | `createNextMetricsRoute`                                 | `{ GET }`                                 | `{ GET, HEAD }`                                               |
  | A 401 answer for a token or a login                      | no challenge                              | has `WWW-Authenticate`                                        |

  What to do:

  - Send the token with the scheme `Bearer`, also from the scraper and the uptime monitor.
  - Write a range with one `/` and a prefix from 0 to 32.
  - Remove the segment exports from the health routes.

  New options: `budgetMs` ends the run before the probe gives up. `protect.onMissingToken: "unavailable"` answers 503 with `HEALTHCHECK_TOKEN_MISSING` while no token is set, for a build without the secrets of the runtime; by default an unset token still throws. White space around a configured token is ignored. Basic authentication accepts logins in any script, and a service name outside ASCII no longer breaks the answer.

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
