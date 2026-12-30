# Implementation playbook

## Build the manager

1. Create a singleton per process with stable service identity and the correct runtime adapter.
2. Register inexpensive liveness checks, traffic-gating readiness checks, initialization startup checks, and protected diagnostics deliberately.
3. Put monitoring metrics in collectors; do not expect exporters to flatten check-local metrics.
4. Set scope-specific criticality before choosing HTTP status behavior in an adapter.
5. Dispose the manager during application teardown or test cleanup.

## Check execution

Use `ctx.signal` in fetch, timers, database clients, and custom waits. The signal aborts at the time limit, or when every caller has left. A client that takes no signal goes on, so give it its own limits, for example `statement_timeout` and `connectionTimeoutMillis` of a `pg` pool. Return stable `HealthErrorInfo.code`; keep volatile exception text in cause fields so serializers can suppress it. Avoid mutations, background jobs, retries outside the manager, or logging secrets from `run`.

The manager bounds concurrent checks and collectors with the configured concurrency. Results complete out of order but checks are sorted by name in the report. Metrics retain collector completion order; exporters that require deterministic output must sort.

## Chained probes

When a check asks the health route of another service, keep three limits in order: budget of the inner route < time limit of the outer check < time limit of the probe. For example `budgetMs: 800`, `httpCheck(..., { method: "HEAD", timeoutMs: 1000 })`. Without a budget one slow optional check of the inner service fails the outer one. Use `HEAD` or a small endpoint, because an unread large body costs its connection.

In your own handler do not pass `request.signal` to `run()`: a client that disconnects early aborts the check, and the next caller waits until the aborted call settles.

## Redaction

Use probe serialization without details. A protected diagnostics route may opt into details and selected error text. Secret-looking keys are redacted, and URLs lose their credentials, query and hash in details, resources and error texts. `allowedDetailKeys` applies recursively per object and can remove more data than intended; test the resulting JSON.

Never rely on manager-level `redaction` or run-level `includeDiagnostics`; both remain deprecated compatibility fields and have no effect.

## Minimum tests

- scope selection and per-scope criticality;
- aggregate status for critical and non-critical failures;
- timeout with both unhealthy policies;
- retry count and retry-on status;
- external abort versus timeout error code;
- collector failure isolation;
- profile visible in check and collector context;
- public serializer suppression and protected opt-in;
- overlapping runs give one call, and a stuck check gives `CHECK_TIMEOUT` within its limit;
- `budgetMs` with a slow optional check;
- shutdown state and dispose behavior when touched.

Use the fake runtime pattern in `packages/healthcheck/core/test/core.test.mjs` for deterministic duration/runtime assertions.
