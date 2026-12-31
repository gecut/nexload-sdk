# Production Guides & Recipes

Authoring custom checks, configuring timeouts and retries, status aggregation rules, and troubleshooting.

**Topic:** guides
**Package:** `@nexload-sdk/healthcheck` v6.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/core/guides/
## Authoring Custom Checks

A check implements a simple async contract returning an object with `status` and optional `metrics`, `details` and `error`:

```ts
import type { HealthCheckDefinition } from "@nexload-sdk/healthcheck";

interface Queryable {
  query(text: string): Promise<unknown>;
}

export function postgresCheck(dbPool: Queryable): HealthCheckDefinition {
  return {
    name: "database.postgres",            // Unique in the manager
    scopes: ["readiness", "diagnostics"], // Excluded from liveness!
    critical: true,                       // Failure marks service unhealthy
    timeoutMs: 3000,                      // Reported as CHECK_TIMEOUT after 3 seconds
    run: async () => {
      await dbPool.query("SELECT 1");
      return { status: "ok" };
    },
  };
}
```

A thrown error is reported as `CHECK_THROWN`. A name that is taken throws `HEALTHCHECK_INVALID_CONFIG`; call `unregister(name)` first to replace a check. It also removes a collector of that name.

***

## How a Run Works

* Runs of the same scope and profile that overlap share the running call of each check and collector. Many probes at once give one query.
* A check or collector ends at its time limit, also when it ignores `ctx.signal`. The limit is its own `timeoutMs`, then the one of `run()`, then `defaults.timeoutMs`, then 1000 ms.
* While a call has not settled, the next call of that check starts only when the old one is older than 30 seconds and older than 10 times its limit.
* `budgetMs` limits the whole run, retries included. Checks that are still pending are reported as `CHECK_TIMEOUT`.
* Each report has its own `metrics`, `details`, `error` and `resources`. Treat objects nested deeper as read-only, because overlapping runs share them.

```ts
const report = await health.run("readiness", { budgetMs: 800 });
```

***

## Shutdown

A manager listens to no signal by default. Name the signals to mark it as shutting down when one arrives:

```ts
import { createHealthManager, shutdownCheck } from "@nexload-sdk/healthcheck";
import { nodeRuntimeAdapter } from "@nexload-sdk/healthcheck-node";

export const health = createHealthManager({
  service: { name: "api" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM", "SIGINT"],
  checks: [shutdownCheck()],
});
```

`shutdownCheck()` then fails readiness, not liveness. The option does not end or delay the process on its own: without another listener the signal ends it as usual, and an app with its own listener owns the exit. The first arrival of a signal ends its tracking.

With `"auto"` or the Bun adapter the option throws. Call `health.setShutdownState(true)` in your own listener instead.

***

## Serving Health Routes

`@nexload-sdk/healthcheck/http` works on every server that speaks `Request` and `Response`. `healthcheck-bun` re-exports both factories. In Next.js use `createNextHealthRoute`, which is the same function, and `createNextMetricsRoute` of `healthcheck-next`.

```ts
import { createHealthRoute } from "@nexload-sdk/healthcheck/http";

export const readiness = createHealthRoute(health, {
  scope: "readiness",
  format: "summary",
  budgetMs: 800,
});

// readiness.GET(request) and readiness.HEAD(request) return a Response.
```

Every answer has `cache-control: no-store, max-age=0`. With `protect: { bearerToken }` the caller sends `Authorization: Bearer <token>`.

### Probes That Call Each Other

When the readiness of one service asks the route of another, the time limit of the outer check must be longer than the budget of the inner route: 1000 ms outside and `budgetMs: 800` inside. Otherwise one slow optional check of the inner service times out the outer one.

```ts
import { httpCheck } from "@nexload-sdk/healthcheck";

const cms = httpCheck("cms.readiness", "https://cms.internal/readyz", {
  method: "HEAD", // or a small endpoint: an unread large body costs its connection
  timeoutMs: 1000,
});
```

***

## Status Aggregation Model

The health manager aggregates results across all executed checks according to strict operational hierarchy:

1. **`unhealthy`**: If ANY critical check fails (`status: "unhealthy"` or unhandled error).
2. **`degraded`**: If all critical checks pass, but one or more non-critical checks return `"degraded"` or `"unhealthy"`.
3. **`ok`**: When all executed checks pass with `"ok"`.

```ts
const report = await health.run("readiness");
```

`reportToHttpStatus(report, policy)` maps a report to the status of an answer, and the routes use it:

| Report | Default | `STRICT_READINESS_HTTP_STATUS_POLICY` |
|---|---|---|
| Only optional checks failed | 200 | 200 |
| A critical check is `degraded` | 200 | 503 |
| A critical check is `unhealthy` | 503 | 503 |

A run of `"all"` takes a check as critical when it is critical in one of its scopes.

***

## The Liveness Cascade Anti-Pattern

> \[!CAUTION]
> **Never Put External Dependencies into Liveness Probes!**
> If your database has an outage and your Postgres check is part of `liveness`, Kubernetes will kill and restart every single application container simultaneously. This creates a massive thundering herd that prevents the database from ever recovering.
>
> * Put database, cache, and third-party checks in **`readiness`**.
> * Put only checks of the process itself, such as timer lag, in **`liveness`**.

***

## Troubleshooting & Common Pitfalls

### 1. Check Is Timing Out Intermittently

At the time limit `ctx.signal` aborts and the check is reported, but a client that does not take the signal goes on with its query. Pass the signal where the client accepts one:

```ts
import { defineHealthCheck } from "@nexload-sdk/healthcheck";

const search = defineHealthCheck({
  name: "search",
  scopes: ["readiness"],
  run: async ({ signal }) => {
    const response = await fetch("https://search.internal/health", { method: "HEAD", signal });
    return { status: response.ok ? "ok" : "unhealthy" };
  },
});
```

A `pg` pool takes no signal. Set `connectionTimeoutMillis` and `statement_timeout` in its options.

### 2. Service Restart Loop During Deployments

Ensure slow cold-start operations (e.g. database migrations) are assigned to the `startup` scope and your deployment orchestrator configures a `startupProbe` with an appropriate `failureThreshold`.

### 3. Sensitive Credentials Leaking in Health Reports

The JSON output leaves out messages, causes and details by default. When you turn them on for a protected route, values with a secret name are hidden and URLs lose their credentials, query and hash. Redaction cannot find a password in free text, and metrics are not redacted, so never write a secret into a message or a metric.
