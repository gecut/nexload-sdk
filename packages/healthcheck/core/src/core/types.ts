export type HealthStatus = "ok" | "degraded" | "unhealthy";

export type HealthScope
  = | "liveness"
    | "readiness"
    | "startup"
    | "diagnostics";

export type HealthRunScope = HealthScope | "all";

export type HealthDataProfile
  = | "probe"
    | "summary"
    | "monitoring"
    | "diagnostics"
    | "full";

export type HealthMetricValue = string | number | boolean | null;

export type HealthMetrics = Record<string, HealthMetricValue>;

export type HealthDetails = Record<string, unknown>;

export interface ServiceIdentity {
  name: string
  version?: string
  environment?: string
  instanceId?: string
}

export interface EnvironmentIdentity {
  name?: string
  region?: string
  zone?: string
}

export interface RuntimeIdentity {
  name: "node" | "bun" | "unknown"
  version?: string
  revision?: string
  platform?: string
  arch?: string
  pid?: number
}

export interface RuntimeMemorySnapshot {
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

export interface RuntimeCpuSnapshot {
  userMicros: number | null
  systemMicros: number | null
  availableParallelism: number | null
}

export interface RuntimeAdapter {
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

export interface HealthErrorInfo {
  code: string
  message: string
  causeName?: string
  causeMessage?: string
  stack?: string
}

export interface HealthMetric {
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

export interface HealthCheckResult<TName extends string = string> {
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

export interface HealthSummary {
  ok: number
  degraded: number
  unhealthy: number
  total: number
  criticalFailed: number
  nonCriticalFailed: number
}

export interface HealthLinks {
  self?: string
  metrics?: string
  diagnostics?: string
}

/**
 * Runs at the same time share the calls of their checks and collectors. Each report has its own
 * metrics, details, errors and resources. Objects nested inside those are shared: treat them as read-only.
 */
export interface HealthReport {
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

export interface RetryPolicy {
  attempts: number
  delayMs?: number
  backoff?: "none" | "linear" | "exponential"
  retryOn?: readonly HealthStatus[]
}

export interface RedactionPolicy {
  redactSecrets: boolean
  redactUrls: "none" | "query" | "origin" | "full"
  includeStack: boolean
  includeErrorMessage: boolean
  allowedDetailKeys?: readonly string[]
}

export interface HealthRunContext {
  scope: HealthRunScope
  signal: AbortSignal
  runtime: RuntimeAdapter
  service: ServiceIdentity
  profile: HealthDataProfile
  now: () => number
  getShutdownState: () => { shuttingDown: boolean, reason?: string }
  result: (result: HealthCheckRunResult) => HealthCheckRunResult
}

export interface HealthCheckRunResult {
  status: HealthStatus
  metrics?: HealthMetrics
  details?: HealthDetails
  error?: HealthErrorInfo
}

export interface HealthCheckDefinition<TName extends string = string> {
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

export interface MetricCollectionResult {
  metrics: readonly HealthMetric[]
  resources?: Record<string, unknown>
}

export interface MetricCollectorDefinition<TName extends string = string> {
  kind?: "collector"
  /** Unique among the collectors of a manager. */
  name: TName
  scopes?: readonly HealthScope[]
  defaultEnabled?: boolean
  timeoutMs?: number
  collect(context: HealthRunContext): Promise<MetricCollectionResult> | MetricCollectionResult
}

export interface HealthManagerOptions {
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

export interface HealthRunOptions {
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

export interface HealthManager {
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

export interface HealthHttpStatusPolicy {
  ok: number
  degraded: number
  unhealthy: number
  /** For a degraded report in which every critical check is `ok`. Defaults to `degraded`. */
  nonCritical?: number
}
