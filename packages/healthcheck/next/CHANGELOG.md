# @nexload-sdk/healthcheck-next

## 4.0.0

### Major Changes

- 4ef0e3e: Write one group per metric and one series per value.

  Prometheus text, before:

  ```text
  nexload_health_check_status{check="cms",scope="all",service="api",status="ok"} 1
  nexload_health_check_duration_milliseconds{check="cms",scope="all",service="api"} 12
  nexload_health_check_status{check="db",scope="all",service="api",status="ok"} 1
  ```

  After:

  ```text
  # TYPE nexload_health_check_status gauge
  nexload_health_check_status{check="cms",scope="all",service="api",status="ok"} 1
  nexload_health_check_status{check="db",scope="all",service="api",status="ok"} 1
  # TYPE nexload_health_check_duration_milliseconds gauge
  nexload_health_check_duration_milliseconds{check="cms",scope="all",service="api"} 12
  ```

  |                                                | Before                                           | After                                                                                                                    |
  | ---------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
  | `# TYPE`                                       | never written                                    | one line above the samples of each metric                                                                                |
  | `# HELP` with `includeDescriptions`            | all at the top                                   | above the samples of its metric                                                                                          |
  | Samples that are equal without a dropped label | all written, and a scraper refuses or loses them | the first one is written, `<prefix>_health_export_dropped_samples` counts the others                                     |
  | `prefix: "my-app"`                             | an invalid name                                  | `my_app_…`                                                                                                               |
  | `prefix: ""`                                   | names with a leading `_`                         | no prefix                                                                                                                |
  | OpenMetrics `counter` and `info`               | no type                                          | the family has no `_total` or `_info` in its `# TYPE` line; without that ending in the metric name the type is `unknown` |
  | OTel `health.status` and `health.check.status` | an attribute `status` besides the value          | no such attribute: `ok` is 1, `degraded` 0.5, `unhealthy` 0                                                              |
  | `OtelMetricRecord.value`                       | number, boolean, text or `null`                  | a number; `true` is 1, `false` is 0, and a metric without a number has no record                                         |

  What to do:

  - Compare the text of a scrape test again. The names and labels of the samples are the same, only their order and the `# TYPE` lines differ.
  - Name your own labels in the new option `allowedLabels: ["queue"]` when two samples differ only in them.
  - Replace a filter on the OTel attribute `status` with a condition on the value, for example `health.check.status < 1`.

  A `component` in `defaultLabels` now stays on the samples of a check without a component. A label value that is not text is written as text and no longer stops the page.

  `createNextMetricsRoute` takes `allowedLabels` and `includeDescriptions` too.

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
- Updated dependencies [4ef0e3e]
- Updated dependencies [0c0011f]
  - @nexload-sdk/healthcheck@6.0.0
  - @nexload-sdk/healthcheck-prometheus@4.0.0

## 3.2.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/healthcheck@5.1.0
  - @nexload-sdk/healthcheck-prometheus@3.1.0

## 3.1.0

### Minor Changes

- bf4e442: IP and CIDR protection now takes the client address from the right end of the proxy header instead of the first entry, which a client could forge. Deployments behind two proxies (for example CDN then nginx) must set `trustedProxyHops: 2`; the default is `1`.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [92e8c29]
  - @nexload-sdk/healthcheck-prometheus@3.0.1
  - @nexload-sdk/healthcheck@5.0.0

## 3.0.0

### Major Changes

- a924230: Release a new major across the healthcheck family. `@nexload-sdk/healthcheck` re-exports `core/types` with `export type *`, so its types can no longer be imported as values; imports were reordered for the modernized ESLint config. No runtime behavior changes.

### Patch Changes

- Updated dependencies [a924230]
  - @nexload-sdk/healthcheck@5.0.0
  - @nexload-sdk/healthcheck-prometheus@3.0.0

## 2.1.0

### Minor Changes

- df4443b: republish

### Patch Changes

- Updated dependencies [df4443b]
  - @nexload-sdk/healthcheck@4.1.0
  - @nexload-sdk/healthcheck-prometheus@2.1.0

## 2.0.1

### Patch Changes

- ad1d0c5: Harden public health report redaction, honor timeout degradation policy, fail closed on invalid Next.js route protection, and emit optional Prometheus HELP descriptions.
- Updated dependencies [ad1d0c5]
  - @nexload-sdk/healthcheck@4.0.1
  - @nexload-sdk/healthcheck-prometheus@2.0.1

## 2.0.0

### Major Changes

- 3dd0f8c: Rebuild HealthCheck Package

### Patch Changes

- Updated dependencies [3dd0f8c]
  - @nexload-sdk/healthcheck@4.0.0
  - @nexload-sdk/healthcheck-prometheus@2.0.0
