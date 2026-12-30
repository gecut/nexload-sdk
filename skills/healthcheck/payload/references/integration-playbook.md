# Integration playbook

## Choose the probe

Select a collection that is always available when Payload is operational and whose access/query path matches the application runtime. Avoid volatile content where zero documents is normal unless no minimum is configured.

Use `expectedMinDocuments` only when document existence is a true operational invariant, such as a required settings record. It is not a general data-quality check, and it makes the query count the matching documents, so use a small collection or a narrow filter.

## Scope and criticality

Defaults are scopes `["readiness"]` and criticality `{ readiness: true, diagnostics: false }`. This removes traffic when Payload is unavailable without making external database failure a process-liveness restart signal.

If adding diagnostics scope, retain non-critical behavior unless product policy requires otherwise. Set `critical: false` when the app can take traffic without the collection. Give each check of a manager its own `name`.

## Timeout

`timeoutMs` is assigned to the definition and enforced by the manager race. A timeout becomes `CHECK_TIMEOUT` with `timedOut: true` under manager policy. `payload.find` receives no AbortSignal, so the underlying database query may continue after the manager returns.

Runs that overlap share one query, so a stuck database does not collect queries. Keep query cost low because timeout is not cancellation, and set `connectionTimeoutMillis` and `statement_timeout` in the pool options of the database adapter. Do not add retry inside the adapter; manager retry policy is a separate core concern.

## Exposure

Serve public readiness without details and with default error suppression. Protect diagnostics if raw details are enabled. Treat collection names, latency, total document counts, and runtime identity as an explicit exposure decision.

Import `payloadHealthCheck` from `@nexload-sdk/healthcheck-payload`; core does not import Payload.
