# API contract

## Manager lifecycle

`createHealthManager(options)` accepts service identity, an optional runtime adapter, environment identity, defaults, scope profiles, checks, and collectors. Register with `register` or `registerCollector`, remove by name with `unregister`, and call `dispose` during teardown. A name that is taken throws `HEALTHCHECK_INVALID_CONFIG`, also in the options. `unregister` removes the check and the collector of a name.

Refused with the same error: a `timeoutMs` or `budgetMs` that is not above 0 and at most 2147483647, a `defaults.concurrency` that is not a whole number of 1 or more (so also `Infinity`), `retries.attempts` that is not a whole number of 0 or more, and `retries.delayMs` that is negative or not finite. `run()` rejects only for a wrong option.

## Shutdown

By default the manager listens to no signal. `shutdownSignals: ["SIGTERM", "SIGINT"]` marks it as shutting down when one arrives, and needs an adapter with `onShutdown` (`nodeRuntimeAdapter()`). With `"auto"` or `bunRuntimeAdapter()` it throws; call `setShutdownState(true, reason)` there.

- `shutdownCheck()` runs in readiness only. A process that drains is alive.
- Without another listener the signal still ends the process at once. An app or library with its own listener owns the exit and the drain.
- The first arrival of a signal ends its tracking. `setShutdownState(false)` does not start it again.
- Keep the function that `onShutdown` of an adapter returns; the callback is dropped when nothing holds it. The manager keeps its own.

## Run

`run(scope, { signal, profile, timeoutMs, budgetMs, includeStacks })`. Runs of the same scope and profile that overlap share the running call of each check and collector. A caller that aborts or runs out of budget leaves the call to the others. While a call has not settled, a new one starts only when the old one is older than 30 seconds and older than 10 times its limit.

Each report has its own metrics, details, errors and resources. Objects nested deeper are shared: treat them as read-only.

## Checks

`defineHealthCheck` adds `kind: "check"` to a `HealthCheckDefinition`:

- `name`: stable name, unique among the checks of the manager.
- `scopes`: explicit subset of liveness, readiness, startup, diagnostics.
- `critical`: boolean or per-scope map.
- `timeoutMs`, `retries`, and `tags`: orchestration metadata.
- `run(context)`: returns status plus optional raw metrics, details, and stable error info.

The manager records observed time, duration, attempt count, timeout state, resolved criticality, and empty metrics when absent.

## Collectors

`defineMetricCollector` adds `kind: "collector"`. A collector may declare scopes and timeout, then returns typed `HealthMetric[]` and optional resource attributes. A collector ends at its time limit like a check. Collector failure does not add a failed check; it emits `collector.<name>.up = 0` into report metrics.

`defaultEnabled` exists in the public type but is not used by manager selection. Do not claim it filters collectors.

## Report

`reportToHttpStatus(report, policy)` maps a report to an HTTP status. `statusToHttpStatus(status, policy)` sees the status alone and cannot tell an optional failure from a critical one.

`HealthReport` uses schema version `2.0` and contains service, scope, aggregate status, runtime/environment identity, summary, sorted checks, collector metrics, and optional resources/links.

`check.metrics` is a raw JSON/report diagnostic map. Monitoring exporters consume only `report.metrics`, which comes from collectors.

## Serialization

`toHealthJson(report, options)` returns a sanitized report. `stringifyHealthJson` JSON-encodes the same shape. `includeDetails` defaults false and `redact` defaults true. Serializer policy, not manager options, controls exposure. Every value is accepted: a cycle becomes `"[circular]"`, and a value that cannot be written `"[unserializable]"`.

## Routes

`@nexload-sdk/healthcheck/http` exports `createHealthRoute(manager, options)` and `createMetricsRoute(manager, { contentType, serialize, scope?, protect?, budgetMs? })`. Both return `{ GET, HEAD }`, `Request` to `Response`. `healthcheck-next` and `healthcheck-bun` re-export or wrap them. Every answer is `no-store`, and the `headers` option cannot change that.
