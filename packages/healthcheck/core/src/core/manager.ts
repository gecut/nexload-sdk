import type { FlightOutcome, FlightResult } from "./flight.js";
import type {
  HealthCheckDefinition,
  HealthCheckResult,
  HealthCheckRunResult,
  HealthDataProfile,
  HealthErrorInfo,
  HealthManager,
  HealthManagerOptions,
  HealthMetric,
  HealthRunContext,
  HealthRunScope,
  HealthScope,
  HealthStatus,
  MetricCollectionResult,
  MetricCollectorDefinition,
  RetryPolicy,
  RuntimeAdapter
} from "./types.js";

import { aggregateStatus, summarizeChecks } from "./aggregate.js";
import {
  assertConcurrency,
  assertDuration,
  assertRetries,
  assertRunOptions,
  invalidConfig,
  MAX_TIMER_MS
} from "./config.js";
import { HEALTH_ERROR_CODES } from "./errors.js";
import { createFlightPool } from "./flight.js";
import { autoRuntimeAdapter } from "./runtime.js";
import { createTimeoutError, sleep } from "./timeout.js";

const DEFAULT_TIMEOUT_MS = 1_000;
const DEFAULT_CONCURRENCY = 8;
const DEFAULT_PROFILE: HealthDataProfile = "summary";
const ALL_SCOPES: readonly HealthScope[] = [
  "liveness",
  "readiness",
  "startup",
  "diagnostics"
];

type CheckValue = HealthCheckRunResult & Required<Pick<HealthCheckRunResult, "metrics">>;

function isScopeMatch (
  scopes: readonly HealthScope[] | undefined, scope: HealthRunScope
): boolean {
  return scope === "all" || !scopes || scopes.includes(scope);
}

function isCritical (
  check: HealthCheckDefinition, scope: HealthRunScope
): boolean {
  const { critical, } = check;

  if (typeof critical === "boolean") return critical;

  // A run of all scopes reports the failure that one of them would report.
  if (scope === "all") {
    return ALL_SCOPES.some((item) => isScopeMatch(
      check.scopes, item
    ) && isCritical(
      check, item
    ));
  }

  return critical?.[scope] ?? (scope === "readiness" || scope === "startup");
}

/** Not a spread: it would run getters, which may throw, and would empty a `Map` or a class instance. Those stay shared. */
function copyObject<T extends object> (value: T): T {
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null
    ? Object.create(
      prototype, Object.getOwnPropertyDescriptors(value)
    ) as T
    : value;
}

/** Callers that share a call each get their own copy, so one can edit its report without changing the others. */
function copyValue ({ status, metrics, details, error, }: CheckValue): CheckValue {
  return {
    status,
    metrics: copyObject(metrics),
    details: details && copyObject(details),
    // The message of an `Error` is not enumerable, so a spread alone would lose it.
    error: error && { ...error, code: error.code, message: error.message, },
  };
}

function asError (value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

function abortedError (reason: unknown): HealthErrorInfo {
  const cause = asError(reason);

  return {
    code: HEALTH_ERROR_CODES.CHECK_ABORTED,
    message: "Health check was aborted.",
    causeName: cause.name,
    causeMessage: cause.message,
  };
}

function failure (outcome: Exclude<FlightOutcome<unknown>, { kind: "value" }>): HealthErrorInfo {
  if (outcome.kind === "aborted") return abortedError(outcome.reason);

  const timedOut = outcome.kind === "timeout";
  const cause = timedOut ? createTimeoutError() : asError(outcome.error);

  return {
    code: timedOut ? HEALTH_ERROR_CODES.CHECK_TIMEOUT : HEALTH_ERROR_CODES.CHECK_THROWN,
    message: timedOut ? "Health check timed out." : "Health check threw an error.",
    causeName: cause.name,
    causeMessage: cause.message,
    stack: timedOut ? undefined : cause.stack,
  };
}

/** A returned result is retried when its status is listed. A check that threw or timed out is always retried. */
function shouldRetry (
  outcome: FlightOutcome<HealthCheckRunResult>, retryOn: readonly HealthStatus[] = ["unhealthy"]
): boolean {
  return outcome.kind === "value" ? retryOn.includes(outcome.value.status) : outcome.kind !== "aborted";
}

function retryDelay (
  { delayMs = 0, backoff, }: RetryPolicy, attempt: number
): number {
  const factor = backoff === "exponential"
    ? 2 ** (attempt - 1)
    : backoff === "linear" ? attempt : 1;

  // 0 times an endless factor is not a number.
  return delayMs === 0
    ? 0
    : Math.min(
      delayMs * factor, MAX_TIMER_MS
    );
}

function assertCheck (check: HealthCheckDefinition): void {
  assertDuration(
    `Check "${check.name}": timeoutMs`, check.timeoutMs
  );
  assertRetries(
    `Check "${check.name}": retries`, check.retries
  );
}

function assertCollector (collector: MetricCollectorDefinition): void {
  assertDuration(
    `Collector "${collector.name}": timeoutMs`, collector.timeoutMs
  );
}

/** A second definition would silently take the place of the first one, which then never runs. */
function assertNameIsFree (
  kind: "check" | "collector", name: string, taken: ReadonlyMap<string, unknown>
): void {
  if (taken.has(name)) {
    throw invalidConfig(`A ${kind} named "${name}" is already registered. Give it another name, or call unregister("${name}") first, which removes the check and the collector of that name.`);
  }
}

async function runLimited<T> (
  items: readonly T[], concurrency: number, task: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const workers = Array.from(
    {
      length: Math.min(
        concurrency, items.length
      ),
    }, async () => {
      while (cursor < items.length) {
        const item = items[cursor];
        cursor += 1;

        if (item !== undefined) {
          await task(item);
        }
      }
    }
  );

  await Promise.all(workers);
}

export function createHealthManager (options: HealthManagerOptions): HealthManager {
  const checks = new Map<string, HealthCheckDefinition>();
  const collectors = new Map<string, MetricCollectorDefinition>();
  const disposers: Array<() => void> = [];
  const runtime: RuntimeAdapter = options.runtime === "auto" || !options.runtime
    ? autoRuntimeAdapter()
    : options.runtime;
  const defaults = options.defaults ?? {};
  const concurrency = defaults.concurrency ?? DEFAULT_CONCURRENCY;
  // One pool per manager: a definition may be shared, but the service and the shutdown state are not.
  const flights = createFlightPool(() => runtime.now());
  let shutdownState: { shuttingDown: boolean, reason?: string } = { shuttingDown: false, };

  assertDuration(
    "defaults.timeoutMs", defaults.timeoutMs
  );
  assertConcurrency(
    "defaults.concurrency", concurrency
  );

  function addCheck (check: HealthCheckDefinition): void {
    assertCheck(check);
    assertNameIsFree(
      "check", check.name, checks
    );
    checks.set(
      check.name, check
    );
  }

  function addCollector (collector: MetricCollectorDefinition): void {
    assertCollector(collector);
    assertNameIsFree(
      "collector", collector.name, collectors
    );
    collectors.set(
      collector.name, collector
    );
  }

  for (const check of options.checks ?? []) addCheck(check);
  for (const collector of options.collectors ?? []) addCollector(collector);

  const manager: HealthManager = {
    register (check) {
      addCheck(check);

      return manager;
    },
    registerCollector (collector) {
      addCollector(collector);

      return manager;
    },
    unregister (name) {
      const hadCheck = checks.delete(name);
      const hadCollector = collectors.delete(name);

      return hadCheck || hadCollector;
    },
    async run (
      scope, runOptions = {}
    ) {
      assertRunOptions(runOptions);

      const observedAt = new Date().toISOString();
      const startedAt = runtime.now();
      const profile = runOptions.profile
        ?? (scope !== "all" ? options.profiles?.[scope] : undefined)
        ?? options.profiles?.default
        ?? defaults.profile
        ?? DEFAULT_PROFILE;
      const selectedChecks = Array.from(checks.values()).filter((check) => isScopeMatch(
        check.scopes, scope
      ));
      const selectedCollectors = Array.from(collectors.values()).filter((collector) => isScopeMatch(
        collector.scopes, scope
      ));
      const results: HealthCheckResult[] = [];
      const metrics: HealthMetric[] = [];
      const resources: Record<string, unknown> = {};

      const makeContext = (signal: AbortSignal): HealthRunContext => ({
        scope,
        signal,
        runtime,
        service: options.service,
        profile,
        now: runtime.now,
        getShutdownState: () => shutdownState,
        result: (result) => result,
      });

      const key = `${scope}:${profile}`;
      const { budgetMs, } = runOptions;
      let budgetSpent = false;

      const remainingMs = () => budgetSpent
        ? 0
        : budgetMs === undefined
          ? Number.POSITIVE_INFINITY
          : startedAt + budgetMs - runtime.now();

      async function join<T> (
        owner: HealthCheckDefinition | MetricCollectorDefinition, start: (signal: AbortSignal) => Promise<T>
      ): Promise<FlightResult<T>> {
        const timeoutMs = owner.timeoutMs ?? runOptions.timeoutMs ?? defaults.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        const waitMs = remainingMs();
        const flight = await flights.join<T>({
          owner,
          key,
          timeoutMs,
          waitMs,
          signal: runOptions.signal,
          start,
        });

        budgetSpent ||= flight.waitOver && waitMs < timeoutMs;

        return flight;
      }

      async function runAttempt (
        check: HealthCheckDefinition, attempt: number
      ): Promise<{ result: HealthCheckResult, retry: boolean }> {
        const { outcome, ...flight } = await join<CheckValue>(
          check, async (signal) => {
            // Read here, so a check that returns nothing counts as a check that threw.
            const { status, metrics, details, error, } = await check.run(makeContext(signal));

            return { status, metrics: metrics ?? {}, details, error, };
          }
        );
        const timedOut = outcome.kind === "timeout";
        const base = {
          name: check.name,
          component: check.component,
          scope,
          critical: isCritical(
            check, scope
          ),
          observedAt: flight.observedAt,
          durationMs: runtime.now() - flight.startedAt,
          timedOut,
          attempt,
          tags: check.tags,
        };
        const retry = shouldRetry(
          outcome, check.retries?.retryOn
        );

        if (outcome.kind === "value") {
          return { result: { ...base, ...copyValue(outcome.value), }, retry, };
        }

        const { stack, ...error } = failure(outcome);
        const includeStack = runOptions.includeStacks ?? defaults.includeStack ?? false;

        return {
          result: {
            ...base,
            status: timedOut && defaults.unhealthyOnTimeout === false ? "degraded" : "unhealthy",
            metrics: {},
            error: includeStack ? { ...error, stack, } : error,
          },
          retry,
        };
      }

      async function runCheck (check: HealthCheckDefinition): Promise<HealthCheckResult> {
        const retries = check.retries ?? { attempts: 0, };

        for (let attempt = 1; ; attempt += 1) {
          const { result, retry, } = await runAttempt(
            check, attempt
          );
          const delayMs = retryDelay(
            retries, attempt
          );

          // `attempts` counts the attempts after the first one.
          const again = retry && attempt <= retries.attempts;

          if (!again || remainingMs() <= delayMs) return result;

          try {
            await sleep(
              delayMs, runOptions.signal
            );
          } catch (reason) {
            return { ...result, error: abortedError(reason), };
          }

          if (remainingMs() <= 0) return result;
        }
      }

      await runLimited(
        selectedChecks, concurrency, async (check) => {
          results.push(await runCheck(check));
        }
      );

      await runLimited(
        selectedCollectors, concurrency, async (collector) => {
          const { outcome, } = await join<MetricCollectionResult>(
            collector, async (signal) => {
              const collection = await collector.collect(makeContext(signal));

              // Read here, so a resource that cannot be read is an error of this collector and not of the run.
              return { metrics: [...collection.metrics], resources: { ...collection.resources, }, };
            }
          );

          if (outcome.kind === "value") {
            metrics.push(...outcome.value.metrics.map((metric) => ({ ...metric, })));
            Object.assign(
              resources, outcome.value.resources
            );

            return;
          }

          metrics.push({
            name: `collector.${collector.name}.up`,
            value: 0,
            unit: "state",
            type: "gauge",
            labels: { collector: collector.name, },
          });
        }
      );

      const summary = summarizeChecks(results);

      return {
        schemaVersion: "2.0",
        service: options.service,
        scope,
        status: aggregateStatus(results),
        observedAt,
        durationMs: runtime.now() - startedAt,
        runtime: runtime.getRuntimeInfo(),
        environment: options.environment,
        summary,
        checks: results.sort((
          a, b
        ) => a.name.localeCompare(b.name)),
        metrics,
        resources: Object.keys(resources).length > 0 ? resources : undefined,
      };
    },
    setShutdownState (
      state, reason
    ) {
      shutdownState = { shuttingDown: state, reason, };
    },
    isShuttingDown () {
      return shutdownState.shuttingDown;
    },
    dispose () {
      for (const dispose of disposers.splice(0)) {
        dispose();
      }
    },
  };

  const shutdownSignals = options.shutdownSignals ?? [];

  if (shutdownSignals.length > 0) {
    if (!runtime.onShutdown) {
      throw invalidConfig("shutdownSignals needs a runtime adapter with onShutdown, such as nodeRuntimeAdapter() of @nexload-sdk/healthcheck-node. Without one, call setShutdownState(true) in the signal handler of the app.");
    }

    // The manager must hold the returned function: an adapter may drop a callback that nothing holds.
    disposers.push(runtime.onShutdown(
      shutdownSignals, (signal) => manager.setShutdownState(
        true, signal
      )
    ));
  }

  return manager;
}
