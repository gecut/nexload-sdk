# Production Guides & Recipes

Configuring container resource checks in Docker/Kubernetes, TCP/DNS network probes, and troubleshooting.

**Topic:** guides
**Package:** `@nexload-sdk/healthcheck-node` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/node/guides/
## Container Resource Checks in Kubernetes / Docker

When running inside containers, Node's `os.totalmem()` reports the host machine's total RAM rather than the container's cgroup memory limit. `@nexload-sdk/healthcheck-node` automatically inspects Linux cgroups to prevent silent out-of-memory (OOM) kills:

```ts
import { containerResourceCheck } from "@nexload-sdk/healthcheck-node";

const check = containerResourceCheck({
  memory: {
    usageRatio: { degraded: 0.8, unhealthy: 0.95 }, // share of the cgroup memory limit
  },
});
```

The ratio is the working set divided by the limit. The working set is the usage without the page cache that the kernel can free at once, so a container that reads many files does not look full.

| State | `memoryCheck()` | `usageRatio` |
|---|---|---|
| A limit | by the ratios | a number |
| No limit, or one above the memory of the host | `ok` | `null` |
| A limit that the process may not read | `degraded`, `METRIC_UNAVAILABLE` | `null` |

Use `runtime: nodeRuntimeAdapter()` for `memoryCheck()` in a container. `runtime: "auto"` sees only the memory of its own process.

***

## Shutdown Signals

```ts
import { createHealthManager, shutdownCheck } from "@nexload-sdk/healthcheck";
import { nodeRuntimeAdapter } from "@nexload-sdk/healthcheck-node";

export const health = createHealthManager({
  service: { name: "api" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM"],
  checks: [shutdownCheck()],
});

// Your own listener owns the exit. Without one the signal ends the process at once, also a second one.
process.on("SIGTERM", () => {
  // Readiness answers 503 now. Close after the load balancer has seen it.
  setTimeout(() => process.exit(0), 10_000);
});
```

* A process with workers, callbacks or a database closes them in one order: see [Shutdown order](https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md).
* The first arrival of a signal ends its tracking. `setShutdownState(false)` does not start it again.
* When you call `nodeRuntimeAdapter().onShutdown()` yourself, keep the function that it returns: the callback is dropped when nothing holds it.
* Do not use `prependOnceListener` for the signal after the manager exists. That listener is gone when the manager looks for others, and the process ends at once.
* Node.js as process 1 of a container ignores a signal that has no listener. Use an init such as `docker run --init`, or your own listener.

***

## TCP & DNS Dependency Probes

Verify external database and downstream microservice reachability during readiness probes:

```ts
import { dnsCheck, tcpCheck } from "@nexload-sdk/healthcheck-node";

// 1. Verify TCP port connectivity (e.g. Postgres or Redis)
const redisTcp = tcpCheck("redis.connection", {
  host: process.env.REDIS_HOST ?? "localhost",
  port: 6379,
  timeoutMs: 2000,
  scopes: ["readiness"],
});

// 2. Verify external DNS resolution
const stripeDns = dnsCheck("dns.stripe", {
  hostname: "api.stripe.com",
  timeoutMs: 1500,
  scopes: ["readiness"],
  critical: false, // optional: its failure degrades the report
});
```

***

## Troubleshooting & Common Pitfalls

### 1. `cgroup` Resource Check Reports "Degraded" on Non-Linux Hosts

On macOS or Windows development machines, Linux cgroup controllers do not exist. `containerResourceCheck` then has no limits to report and is `degraded` with low confidence. `memoryCheck()` is `ok`, because there is no limit.

### 2. TCP Probe Leaks Sockets

`tcpCheck` destroys its socket when the connection opens, fails or reaches the time limit, and `dnsCheck` cancels its query. `tcpCheck` with a host name uses the lookup of the system, which cannot be cancelled: a silent DNS server can hold the process until that lookup ends.
