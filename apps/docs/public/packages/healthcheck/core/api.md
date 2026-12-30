# API Reference & Compatibility

Complete public API symbol reference, types, and runtime compatibility matrix for Healthcheck Core.

**Topic:** api
**Package:** `@nexload-sdk/healthcheck` v5.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/core/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `aggregateStatus`

```ts
aggregateStatus(results: readonly HealthCheckResult[]) => HealthStatus
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/aggregate.ts#L18)

### `autoRuntimeAdapter`

```ts
autoRuntimeAdapter() => RuntimeAdapter
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/runtime.ts#L135)

### `createAbortSignal`

```ts
createAbortSignal(timeoutMs: number | undefined, parent?: AbortSignal) => { signal: AbortSignal; dispose: () => void; }
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/timeout.ts#L7)

### `createHealthManager`

```ts
createHealthManager(options: HealthManagerOptions) => HealthManager
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/manager.ts#L194)

### `createHealthRoute`

```ts
createHealthRoute(manager: HealthRouteManager, options: HealthRouteOptions) => HealthRoute
```

**Exported from:** `@nexload-sdk/healthcheck/http`

Serves the report of a scope. The handler reads the headers of the request before it does anything else, so
Next.js serves the route at request time, with `cacheComponents` too, and no segment config is needed.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L139)

### `createMetricsRoute`

```ts
createMetricsRoute(manager: HealthRouteManager, options: MetricsRouteOptions) => HealthRoute
```

**Exported from:** `@nexload-sdk/healthcheck/http`

Serves a report for a monitoring system. The status is `200` for every report: `x-health-status` tells its state.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L186)

### `defineHealthCheck`

```ts
defineHealthCheck<TName extends string>(definition: HealthCheckDefinition<TName>) => HealthCheckDefinition<TName>
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/define.ts#L6)

### `defineMetricCollector`

```ts
defineMetricCollector<TName extends string>(definition: MetricCollectorDefinition<TName>) => MetricCollectorDefinition<TName>
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/define.ts#L10)

### `genericRuntimeAdapter`

```ts
genericRuntimeAdapter() => RuntimeAdapter
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/runtime.ts#L123)

### `httpCheck`

```ts
httpCheck(name: string, url: string | URL, options?: HttpCheckOptions) => HealthCheckDefinition<string>
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/http-check.ts#L96)

### `memoryCheck`

```ts
memoryCheck(options?: { scopes?: readonly HealthScope[]; availableRatio?: { degraded: number; unhealthy: number; }; usedRatio?: { degraded: number; unhealthy: number; }; critical?: boolean | Partial<Record<HealthScope, boolean>>; }) => HealthCheckDefinition<"memory">
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/checks.ts#L125)

### `reportToHttpStatus`

```ts
reportToHttpStatus(report: Pick<HealthReport, "status" | "summary">, policy?: HealthHttpStatusPolicy) => number
```

**Exported from:** `@nexload-sdk/healthcheck`

Maps a report, and tells a failed optional check from a degraded critical one.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/http.ts#L29)

### `runtimeInfoCheck`

```ts
runtimeInfoCheck(options?: { scopes?: readonly HealthScope[]; critical?: boolean; }) => HealthCheckDefinition<"runtime.info">
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/checks.ts#L31)

### `runtimeMetricsCollector`

```ts
runtimeMetricsCollector(options?: { scopes?: readonly HealthScope[]; }) => MetricCollectorDefinition<"runtime.metrics">
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/collectors.ts#L9)

### `shutdownCheck`

```ts
shutdownCheck(options?: { scopes?: readonly HealthScope[]; }) => HealthCheckDefinition<"shutdown">
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/checks.ts#L51)

### `sleep`

```ts
sleep(ms: number, signal?: AbortSignal) => Promise<void>
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/timeout.ts#L45)

### `startupCheck`

```ts
startupCheck(options: { isStarted: () => boolean | Promise<boolean>; scopes?: readonly HealthScope[]; timeoutMs?: number; }) => HealthCheckDefinition<"startup">
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/checks.ts#L69)

### `statusToHttpStatus`

```ts
statusToHttpStatus(status: HealthStatus, policy?: HealthHttpStatusPolicy) => number
```

**Exported from:** `@nexload-sdk/healthcheck`

Maps a status alone. It cannot see which checks failed, so it does not use `nonCritical`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/http.ts#L22)

### `stringifyHealthJson`

```ts
stringifyHealthJson(report: HealthReport, options?: HealthJsonOptions) => string
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/serializers.ts#L337)

### `summarizeChecks`

```ts
summarizeChecks(results: readonly HealthCheckResult[]) => HealthSummary
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/aggregate.ts#L7)

### `timerLagCheck`

```ts
timerLagCheck(options?: { scopes?: readonly HealthScope[]; sampleMs?: number; thresholds?: { degradedMs: number; unhealthyMs: number; }; critical?: boolean; }) => HealthCheckDefinition<"timer.lag">
```

**Exported from:** `@nexload-sdk/healthcheck`

Public function exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/checks.ts#L90)

### `toHealthJson`

```ts
toHealthJson(report: HealthReport, options?: HealthJsonOptions) => HealthReport
```

**Exported from:** `@nexload-sdk/healthcheck`

Makes the report that a client may read. The result is always accepted by `JSON.stringify`: a `Map` becomes an
object, a `Set` a list, a `bigint` a string and an `Error` its name. `"[circular]"` and `"[unserializable]"` stand
for values that cannot be written.

Unless `redact` is false, values with a secret name are hidden in details and resources, and URLs in details,
resources and error texts lose their credentials and what `redaction.redactUrls` names. Metrics are not redacted.

A value that starts with a URL is read as one URL. Inside a sentence a URL ends at the first space, so what follows a
space in its path or query stays. Credentials without `://` are only hidden under a secret name.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/serializers.ts#L296)

## Constants

### `DEFAULT_HTTP_STATUS_POLICY`

```ts
DEFAULT_HTTP_STATUS_POLICY: HealthHttpStatusPolicy
```

**Exported from:** `@nexload-sdk/healthcheck`

Public constant exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/http.ts#L7)

### `HEALTH_ERROR_CODES`

```ts
HEALTH_ERROR_CODES: { readonly CHECK_THROWN: "CHECK_THROWN"; readonly CHECK_TIMEOUT: "CHECK_TIMEOUT"; readonly CHECK_ABORTED: "CHECK_ABORTED"; readonly HEALTHCHECK_TIMEOUT: "HEALTHCHECK_TIMEOUT"; readonly HEALTHCHECK_ABORTED: "HEALTHCHECK_ABORTED"; readonly HEALTHCHECK_DEPENDENCY_UNAVAILABLE: "HEALTHCHECK_DEPENDENCY_UNAVAILABLE"; readonly HEALTHCHECK_CONTAINER_LIMIT_UNAVAILABLE: "HEALTHCHECK_CONTAINER_LIMIT_UNAVAILABLE"; readonly HEALTHCHECK_ROUTE_UNAUTHORIZED: "HEALTHCHECK_ROUTE_UNAUTHORIZED"; readonly HEALTHCHECK_TOKEN_MISSING: "HEALTHCHECK_TOKEN_MISSING"; readonly HEALTHCHECK_INVALID_CONFIG: "HEALTHCHECK_INVALID_CONFIG"; readonly HTTP_STATUS_MISMATCH: "HTTP_STATUS_MISMATCH"; readonly HTTP_BODY_MISMATCH: "HTTP_BODY_MISMATCH"; readonly TCP_CONNECT_FAILED: "TCP_CONNECT_FAILED"; readonly DNS_RESOLVE_FAILED: "DNS_RESOLVE_FAILED"; readonly DATABASE_PING_FAILED: "DATABASE_PING_FAILED"; readonly PAYLOAD_QUERY_FAILED: "PAYLOAD_QUERY_FAILED"; readonly RUNTIME_UNSUPPORTED: "RUNTIME_UNSUPPORTED"; readonly METRIC_UNAVAILABLE: "METRIC_UNAVAILABLE"; }
```

**Exported from:** `@nexload-sdk/healthcheck`

Public constant exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/errors.ts#L1)

### `STRICT_READINESS_HTTP_STATUS_POLICY`

```ts
STRICT_READINESS_HTTP_STATUS_POLICY: HealthHttpStatusPolicy
```

**Exported from:** `@nexload-sdk/healthcheck`

Refuses traffic when a critical check is not `ok`. A failed optional check keeps 200, see `reportToHttpStatus`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/http.ts#L14)

## Interfaces

### `EnvironmentIdentity`

```ts
interface EnvironmentIdentity {
  name?: string
  region?: string
  zone?: string
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L31)

### `HealthCheckDefinition`

```ts
interface HealthCheckDefinition<TName extends string = string> {
  kind?: "check"
  /** Unique among the checks of a manager. */
  name: TName
  component?: string
  scopes: readonly HealthScope[]
  /**
   * An `unhealthy` critical check makes the report `unhealthy`, any other failed check makes it `degraded`.
   * A scope without a value is critical for `readiness` and `startup`. In a run of `"all"` the check is
   * critical when it is critical in one of its `scopes`.
   */
  critical?: boolean | Partial<Record<HealthScope, boolean>>
  timeoutMs?: number
  retries?: RetryPolicy
  tags?: readonly string[]
  run(context: HealthRunContext): Promise<HealthCheckRunResult> | HealthCheckRunResult
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L195)

### `HealthCheckResult`

```ts
interface HealthCheckResult<TName extends string = string> {
  name: TName
  component?: string
  scope: HealthRunScope
  status: HealthStatus
  critical: boolean
  observedAt: string
  durationMs: number
  timedOut: boolean
  attempt: number
  metrics: HealthMetrics
  details?: HealthDetails
  error?: HealthErrorInfo
  tags?: readonly string[]
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L111)

### `HealthCheckRunResult`

```ts
interface HealthCheckRunResult {
  status: HealthStatus
  metrics?: HealthMetrics
  details?: HealthDetails
  error?: HealthErrorInfo
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L188)

### `HealthErrorInfo`

```ts
interface HealthErrorInfo {
  code: string
  message: string
  causeName?: string
  causeMessage?: string
  stack?: string
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L86)

### `HealthHttpStatusPolicy`

```ts
interface HealthHttpStatusPolicy {
  ok: number
  degraded: number
  unhealthy: number
  /** For a degraded report in which every critical check is `ok`. Defaults to `degraded`. */
  nonCritical?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L285)

### `HealthJsonOptions`

```ts
interface HealthJsonOptions {
  includeDetails?: boolean
  redact?: boolean
  redaction?: Partial<RedactionPolicy>
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/serializers.ts#L279)

### `HealthLinks`

```ts
interface HealthLinks {
  self?: string
  metrics?: string
  diagnostics?: string
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L136)

### `HealthManager`

```ts
interface HealthManager {
  /** Throws `HEALTHCHECK_INVALID_CONFIG` when a check has this name. `unregister` frees it, and removes a collector of that name too. */
  register(check: HealthCheckDefinition): HealthManager
  /** Throws `HEALTHCHECK_INVALID_CONFIG` when a collector has this name. `unregister` frees it, and removes a check of that name too. */
  registerCollector(collector: MetricCollectorDefinition): HealthManager
  /** Removes the check and the collector of this name. Returns false when there is neither. */
  unregister(name: string): boolean
  run(scope: HealthRunScope, options?: HealthRunOptions): Promise<HealthReport>
  setShutdownState(state: boolean, reason?: string): void
  isShuttingDown(): boolean
  dispose(): void
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L272)

### `HealthManagerOptions`

```ts
interface HealthManagerOptions {
  service: ServiceIdentity
  runtime?: RuntimeAdapter | "auto"
  environment?: EnvironmentIdentity
  defaults?: {
    timeoutMs?: number
    /** How many checks run at once, and how many collectors after them. A whole number of 1 or more, 8 by default. */
    concurrency?: number
    /** Defaults to true. Set false to report timed-out checks as degraded. */
    unhealthyOnTimeout?: boolean
    includeStack?: boolean
    profile?: HealthDataProfile
  }
  /** Profiles are passed to checks and collectors as context hints. */
  profiles?: Partial<Record<HealthScope, HealthDataProfile>> & { default?: HealthDataProfile }
  /** @deprecated Configure redaction when calling toHealthJson or stringifyHealthJson. */
  redaction?: Partial<RedactionPolicy>
  checks?: readonly HealthCheckDefinition[]
  collectors?: readonly MetricCollectorDefinition[]
  /**
   * Signals that mark the manager as shutting down, for example `["SIGTERM", "SIGINT"]`. None by default.
   * Needs a runtime adapter with `onShutdown`, such as `nodeRuntimeAdapter()`. With that adapter a process
   * without another listener for the signal still ends. An app with its own listener ends the process itself.
   * The first arrival of a signal ends its tracking: the manager stays marked, and
   * `setShutdownState(false)` does not start the tracking again.
   */
  shutdownSignals?: readonly string[]
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L228)

### `HealthMetric`

```ts
interface HealthMetric {
  name: string
  value: HealthMetricValue
  unit?:
    | "bytes"
    | "seconds"
    | "milliseconds"
    | "ratio"
    | "count"
    | "percent"
    | "state"
  type?: "gauge" | "counter" | "histogram" | "info"
  labels?: Record<string, string>
  description?: string
  observedAt?: string
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L94)

### `HealthReport`

```ts
interface HealthReport {
  schemaVersion: "2.0"
  service: ServiceIdentity
  scope: HealthRunScope
  status: HealthStatus
  observedAt: string
  durationMs: number
  runtime: RuntimeIdentity
  environment?: EnvironmentIdentity
  summary: HealthSummary
  checks: readonly HealthCheckResult[]
  metrics: readonly HealthMetric[]
  resources?: Record<string, unknown>
  links?: HealthLinks
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Runs at the same time share the calls of their checks and collectors. Each report has its own
metrics, details, errors and resources. Objects nested inside those are shared: treat them as read-only.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L146)

### `HealthRoute`

```ts
interface HealthRoute {
  GET: (request: Request) => Promise<Response>
  /** The status and headers of `GET` without a body. */
  HEAD: (request: Request) => Promise<Response>
}
```

**Exported from:** `@nexload-sdk/healthcheck/http`

Web-standard handlers. They fit a Next.js route file and the `routes` of `Bun.serve`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L16)

### `HealthRouteOptions`

```ts
interface HealthRouteOptions {
  scope: HealthScope
  format?: "json" | "summary"
  httpStatus?: HealthHttpStatusPolicy
  /** For the `json` format. */
  includeDetails?: boolean | ((request: Request) => boolean)
  protect?: HealthRouteProtection
  /** Added to the answer. `cache-control` is always `no-store`. */
  headers?: HeadersInit | ((report: HealthReport) => HeadersInit)
  cache?: "no-store"
  /**
   * The longest time the run may take. Checks that are still pending are reported as `CHECK_TIMEOUT`.
   * Keep it below the time limit of the probe that calls the route.
   */
  budgetMs?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck/http`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L24)

### `HealthRouteProtection`

```ts
interface HealthRouteProtection {
  /** Expected as `Authorization: Bearer <token>`. White space around the configured token is ignored. */
  bearerToken?: string | undefined
  /**
   * What an unset or empty `bearerToken` does. `"throw"`, the default, refuses it when the route is created.
   * `"unavailable"` answers each request with `503` and runs no check, for a build without the secrets of the runtime.
   * Needs the key `bearerToken`, also when its value is `undefined`.
   */
  onMissingToken?: "throw" | "unavailable"
  basicAuth?: {
    username: string
    password: string
  }
  /** IPv4 ranges such as `10.0.0.0/8`. Needs `trustProxy`. */
  allowCidrs?: readonly string[]
  /** IPv4 addresses. Needs `trustProxy`. */
  allowIps?: readonly string[]
  trustProxy?: boolean
  proxyHeader?: "x-forwarded-for" | "x-real-ip" | string
  trustedProxyHops?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck/http`

Who may read a route. A request must pass every policy that is set.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/protection.ts#L5)

### `HealthRunContext`

```ts
interface HealthRunContext {
  scope: HealthRunScope
  signal: AbortSignal
  runtime: RuntimeAdapter
  service: ServiceIdentity
  profile: HealthDataProfile
  now: () => number
  getShutdownState: () => { shuttingDown: boolean, reason?: string }
  result: (result: HealthCheckRunResult) => HealthCheckRunResult
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L177)

### `HealthRunOptions`

```ts
interface HealthRunOptions {
  signal?: AbortSignal
  profile?: HealthDataProfile
  /** @deprecated Select a profile and configure serializer detail options instead. */
  includeDiagnostics?: boolean
  includeStacks?: boolean
  /** Time limit of each check and collector that has none of its own. */
  timeoutMs?: number
  /**
   * The longest time the whole run may take, retries included. Checks that are still pending are
   * reported as `CHECK_TIMEOUT` and keep running for other callers.
   */
  budgetMs?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L257)

### `HealthSummary`

```ts
interface HealthSummary {
  ok: number
  degraded: number
  unhealthy: number
  total: number
  criticalFailed: number
  nonCriticalFailed: number
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L127)

### `HttpCheckOptions`

```ts
interface HttpCheckOptions {
  scopes?: readonly HealthScope[]
  /** Defaults to `{ readiness: true, diagnostics: false }`. */
  critical?: boolean | Partial<Record<HealthScope, boolean>>
  method?: "GET" | "HEAD" | "POST"
  headers?: HeadersInit
  body?: BodyInit | null
  /** Defaults to 200-399. */
  expectedStatus?: number | readonly number[] | { min: number, max: number }
  /** Defaults to `"manual"` when `expectedStatus` accepts a redirect such as 302, else to `"follow"`. */
  redirect?: RequestRedirect
  /** Gets the whole body. `false` and an error both mean `HTTP_BODY_MISMATCH`. */
  validateBody?: (body: string, response: Response) => boolean | Promise<boolean>
  timeoutMs?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/http-check.ts#L11)

### `MetricCollectionResult`

```ts
interface MetricCollectionResult {
  metrics: readonly HealthMetric[]
  resources?: Record<string, unknown>
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L213)

### `MetricCollectorDefinition`

```ts
interface MetricCollectorDefinition<TName extends string = string> {
  kind?: "collector"
  /** Unique among the collectors of a manager. */
  name: TName
  scopes?: readonly HealthScope[]
  defaultEnabled?: boolean
  timeoutMs?: number
  collect(context: HealthRunContext): Promise<MetricCollectionResult> | MetricCollectionResult
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L218)

### `MetricsRouteOptions`

```ts
interface MetricsRouteOptions {
  contentType: string
  serialize: (report: HealthReport) => string
  /** `"all"` by default. */
  scope?: HealthRunScope
  protect?: HealthRouteProtection
  /** The longest time the run may take. */
  budgetMs?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck/http`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L41)

### `RedactionPolicy`

```ts
interface RedactionPolicy {
  redactSecrets: boolean
  redactUrls: "none" | "query" | "origin" | "full"
  includeStack: boolean
  includeErrorMessage: boolean
  allowedDetailKeys?: readonly string[]
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L169)

### `RetryPolicy`

```ts
interface RetryPolicy {
  attempts: number
  delayMs?: number
  backoff?: "none" | "linear" | "exponential"
  retryOn?: readonly HealthStatus[]
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L162)

### `RuntimeAdapter`

```ts
interface RuntimeAdapter {
  name: RuntimeIdentity["name"]
  now(): number
  uptimeSeconds(): number | null
  getRuntimeInfo(): RuntimeIdentity
  getMemory?(): RuntimeMemorySnapshot | Promise<RuntimeMemorySnapshot>
  getCpu?(previous?: RuntimeCpuSnapshot): RuntimeCpuSnapshot | Promise<RuntimeCpuSnapshot>
  /**
   * Calls back when the process gets one of the signals. An adapter may end the tracking of a signal
   * when it arrives, so that the process can end. Keep the returned function: it ends the
   * tracking, and an adapter may drop a callback when nothing holds that function any more.
   */
  onShutdown?(signals: readonly string[], callback: (signal: string) => void): () => void
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L71)

### `RuntimeCpuSnapshot`

```ts
interface RuntimeCpuSnapshot {
  userMicros: number | null
  systemMicros: number | null
  availableParallelism: number | null
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L65)

### `RuntimeIdentity`

```ts
interface RuntimeIdentity {
  name: "node" | "bun" | "unknown"
  version?: string
  revision?: string
  platform?: string
  arch?: string
  pid?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L37)

### `RuntimeMemorySnapshot`

```ts
interface RuntimeMemorySnapshot {
  rssBytes: number | null
  heapTotalBytes: number | null
  heapUsedBytes: number | null
  externalBytes: number | null
  arrayBuffersBytes: number | null
  /** The memory limit of the process or its container. `null` means that there is no limit, unless `limitUnknown` is set. */
  constrainedBytes: number | null
  /** `true` when there can be a limit that the adapter was not allowed to read. */
  limitUnknown?: boolean
  availableBytes: number | null
  totalBytes: number | null
  /** Used part of the limit. `null` without a limit. */
  usedRatio: number | null
  /** Free part of the limit. `null` without a limit. */
  availableRatio: number | null
  source: string
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L46)

### `ServiceIdentity`

```ts
interface ServiceIdentity {
  name: string
  version?: string
  environment?: string
  instanceId?: string
}
```

**Exported from:** `@nexload-sdk/healthcheck`

Public interface exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L24)

## Types

### `HealthDataProfile`

```ts
type HealthDataProfile
  = | "probe"
    | "summary"
    | "monitoring"
    | "diagnostics"
    | "full";
```

**Exported from:** `@nexload-sdk/healthcheck`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L11)

### `HealthDetails`

```ts
type HealthDetails = Record<string, unknown>;
```

**Exported from:** `@nexload-sdk/healthcheck`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L22)

### `HealthErrorCode`

```ts
type HealthErrorCode
  = (typeof HEALTH_ERROR_CODES)[keyof typeof HEALTH_ERROR_CODES];
```

**Exported from:** `@nexload-sdk/healthcheck`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/errors.ts#L22)

### `HealthMetricValue`

```ts
type HealthMetricValue = string | number | boolean | null;
```

**Exported from:** `@nexload-sdk/healthcheck`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L18)

### `HealthMetrics`

```ts
type HealthMetrics = Record<string, HealthMetricValue>;
```

**Exported from:** `@nexload-sdk/healthcheck`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L20)

### `HealthRouteManager`

```ts
type HealthRouteManager = Pick<HealthManager, "run">;
```

**Exported from:** `@nexload-sdk/healthcheck/http`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L22)

### `HealthRunScope`

```ts
type HealthRunScope = HealthScope | "all";
```

**Exported from:** `@nexload-sdk/healthcheck`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L9)

### `HealthScope`

```ts
type HealthScope
  = | "liveness"
    | "readiness"
    | "startup"
    | "diagnostics";
```

**Exported from:** `@nexload-sdk/healthcheck`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L3)

### `HealthStatus`

```ts
type HealthStatus = "ok" | "degraded" | "unhealthy";
```

**Exported from:** `@nexload-sdk/healthcheck`

Public type exported by @nexload-sdk/healthcheck.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/core/types.ts#L1)

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Node.js** | `>=22.12.0` | Tested on Node 22 and 24 |
| **Bun** | `>=1.0.0` | Verified on Bun 1.1+ |
| **Edge Runtimes** | V8 / Cloudflare Workers | Core orchestration is edge-safe |
| **Module Format** | ESM only | Native ECMAScript Modules |
| **Side Effects** | `false` | Fully tree-shakeable |
