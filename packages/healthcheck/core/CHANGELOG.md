# @nexload-sdk/healthcheck

## 6.0.0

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

- 4ef0e3e: Run each check once at a time and end it on time, refuse wrong settings, and tell an optional failure from a critical one.

  |                                                                | Before                                     | After                                                                                                  |
  | -------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
  | Two checks, or two collectors, with one name                   | the second one silently replaced the first | throws `HEALTHCHECK_INVALID_CONFIG`, in the options, `register()` and `registerCollector()`            |
  | `defaults.concurrency`                                         | any number, also `Infinity`                | a whole number of 1 or more                                                                            |
  | `timeoutMs`                                                    | any number; 0 meant no limit               | above 0 and at most 2147483647                                                                         |
  | `retries.attempts`                                             | any number                                 | a whole number of 0 or more                                                                            |
  | `retries.delayMs`                                              | any number                                 | a finite number of 0 or more                                                                           |
  | Runs of one scope and profile that overlap                     | each one called every check                | they share the running call of a check or collector                                                    |
  | A collector that ignores its signal                            | the run waited for it                      | it ends at its time limit with `collector.<name>.up = 0`; the `timeoutMs` of `run()` counts for it too |
  | A check in a run of `"all"`                                    | critical only with `critical: true`        | critical when it is critical in one of its scopes, so the report can be `unhealthy`                    |
  | `STRICT_READINESS_HTTP_STATUS_POLICY`, a failed optional check | 503                                        | 200 through a route or `reportToHttpStatus(report, policy)`                                            |
  | `shutdownCheck()`                                              | liveness and readiness                     | readiness only                                                                                         |

  What to do:

  - Replace a definition with `unregister(name)` and then `register(definition)`. `unregister` removes the check and the collector of that name.
  - Give a check that had `timeoutMs: 0` a real limit.
  - `shutdownCheck({ scopes: ["liveness", "readiness"] })` brings the old scopes back. Prefer the default: a process that finishes its work must not be restarted.
  - `statusToHttpStatus(report.status, STRICT_READINESS_HTTP_STATUS_POLICY)` still gives 503 for every `degraded` report. Use `reportToHttpStatus(report, policy)` in your own handlers. A critical check that is `degraded` gives 503 with both.
  - Look at alerts on the `"all"` series of the metrics route: they can now show `unhealthy`.

  New: `run(scope, { budgetMs })` limits the whole run, retries included. Checks that are still pending are reported as `CHECK_TIMEOUT` and go on for the other callers. While a call has not settled, a new one starts only when the old one is older than 30 seconds and older than 10 times its limit. Objects nested inside the metrics, details and resources of a report can be shared by overlapping runs, so treat them as read-only.

  A run whose caller aborts during a retry delay now resolves with `CHECK_ABORTED`; before, it rejected. A check that throws before its first `await` no longer ends the process as an unhandled rejection, and timers and abort listeners end with the run.

  The JSON output hides more and never throws:

  - URLs in details, resources and error texts lose their user and password, also in connection strings with several hosts and in the middle of a sentence. When the end of a password is not clear, or the host is a list of properties as in `mysql://(host=a,password=b)/db`, the whole URL becomes `"[redacted-url]"`. Before, only the query and the hash of a text that was a valid URL were removed.
  - A name is secret when it contains `token`, `secret`, `password`, `authorization`, `cookie`, `apiKey`, `connectionString`, `databaseUrl` or `dsn`. Before, every name with `connection` or `string` was hidden too, so `connections` and `stringLength` now show their value.
  - A `Map` becomes an object, a `Set` a list, a `bigint` a string, an `Error` its name, and a `Date` or a `URL` its text. `"[circular]"` and `"[unserializable]"` stand for the values that cannot be written. Before, a cycle or a `bigint` made the serializer throw, and a `Date` was written as `{}`.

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

## 5.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.

## 5.0.0

### Major Changes

- a924230: Release a new major across the healthcheck family. `@nexload-sdk/healthcheck` re-exports `core/types` with `export type *`, so its types can no longer be imported as values; imports were reordered for the modernized ESLint config. No runtime behavior changes.

## 4.1.0

### Minor Changes

- df4443b: republish

## 4.0.1

### Patch Changes

- ad1d0c5: Harden public health report redaction, honor timeout degradation policy, fail closed on invalid Next.js route protection, and emit optional Prometheus HELP descriptions.

## 4.0.0

### Major Changes

- 3dd0f8c: Rebuild HealthCheck Package

## 3.0.0

### Major Changes

- 8e2ccd3: rebuild all with ai

### Patch Changes

- Updated dependencies [8e2ccd3]
  - @nexload-sdk/logger@4.0.0
  - @nexload-sdk/env@3.0.0

## 2.1.5

### Patch Changes

- d50bedc: .
- Updated dependencies [d50bedc]
  - @nexload-sdk/logger@3.1.3
  - @nexload-sdk/env@2.2.3

## 2.1.4

### Patch Changes

- 375efd2: update deps and rebuild
- Updated dependencies [375efd2]
  - @nexload-sdk/logger@3.1.2
  - @nexload-sdk/env@2.2.2

## 2.1.3

### Patch Changes

- 45f667b: rebuild bundler
- Updated dependencies [45f667b]
  - @nexload-sdk/env@2.2.1
  - @nexload-sdk/logger@3.1.1

## 2.1.2

### Patch Changes

- 4cd35f4: update deps

## 2.1.1

### Patch Changes

- Updated dependencies [bb50397]
  - @nexload-sdk/logger@3.0.0
  - @nexload-sdk/env@2.1.2

## 2.1.0

### Minor Changes

- a3a7a72: update

### Patch Changes

- Updated dependencies [a3a7a72]
  - @nexload-sdk/env@2.1.0
  - @nexload-sdk/logger@2.2.0

## 2.0.3

### Patch Changes

- acb2fb3: reinit
- Updated dependencies [acb2fb3]
  - @nexload-sdk/logger@2.1.3
  - @nexload-sdk/env@2.0.3

## 2.0.2

### Patch Changes

- 5950342: update
- Updated dependencies [5950342]
  - @nexload-sdk/logger@2.1.1
  - @nexload-sdk/env@2.0.2

## 2.0.1

### Patch Changes

- 43e467a: reinit
- Updated dependencies [43e467a]
  - @nexload-sdk/env@2.0.1
  - @nexload-sdk/logger@2.0.1

## 2.0.0

### Major Changes

- ca080ba: reinit

### Patch Changes

- Updated dependencies [ca080ba]
  - @nexload-sdk/env@2.0.0
  - @nexload-sdk/logger@2.0.0

## 1.0.2

### Patch Changes

- 8c0d1d9: reinit
- Updated dependencies [8c0d1d9]
  - @nexload-sdk/env@1.0.4
  - @nexload-sdk/logger@1.0.5

## 1.0.1

### Patch Changes

- 5ce3078: rever
- Updated dependencies [5ce3078]
  - @nexload-sdk/env@1.0.3
  - @nexload-sdk/logger@1.0.4

## 1.0.0

### Major Changes

- 6ca08fc: init
