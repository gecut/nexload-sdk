# Production Guides & Recipes

Probing Payload collections, database latency, lightweight health queries, and troubleshooting.

**Topic:** guides
**Package:** `@nexload-sdk/healthcheck-payload` v3.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/payload/guides/
## Lightweight Readiness Probing

To minimize database load during frequent health checks (e.g. every 5-10 seconds by Kubernetes):

```ts
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";

const check = payloadHealthCheck(payload, {
  collection: "users",
  // Excluded from liveness probe:
  scopes: ["readiness"],
  timeoutMs: 3000,
});
```

The check asks for one document with `depth: 0` and `pagination: false`, so the database makes no count and the metric `totalDocs` is `null`. With `expectedMinDocuments` the query counts the matching documents; use it only for a small collection.

***

## Several Checks in One Manager

Names are unique, and the default name is `payload`. Give a second check its own, and make it optional when the app works without it:

```ts
import { payloadHealthCheck } from "@nexload-sdk/healthcheck-payload";

const checks = [
  payloadHealthCheck(payload, { collection: "users" }),
  payloadHealthCheck(payload, {
    name: "payload.settings",
    collection: "settings",
    critical: false,
  }),
];
```

***

## Troubleshooting & Common Pitfalls

### 1. `PAYLOAD_QUERY_FAILED`

The query failed, or found fewer documents than `expectedMinDocuments`. Check database pool exhaustion, connection string validity, or network partitions. A query that is too slow gives `CHECK_TIMEOUT` and goes on in the database, because `payload.find()` takes no signal. Set `connectionTimeoutMillis` and `statement_timeout` in the pool options of your database adapter.

### 2. Readiness Probe Is Slow (>1 second)

Ensure the checked collection has an index and does not execute heavy `afterRead` hooks. If needed, create a dedicated minimal `_health` collection with a single static document.

### 3. Never Assign Payload Database Check to Liveness

If the database goes down, liveness failure will cause continuous pod restarts. Always assign database checks to `scopes: ["readiness"]`.
