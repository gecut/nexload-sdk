# Overview & Quick Start

Bun runtime adapter and server metrics health check integration for Bun HTTP services.

**Topic:** overview
**Package:** `@nexload-sdk/healthcheck-bun` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/bun/
**Package:** `@nexload-sdk/healthcheck-bun`

**Workspace version:** `4.0.0`

Bun runtime adapter and Bun server metrics for @nexload-sdk/healthcheck.

[npm](https://www.npmjs.com/package/@nexload-sdk/healthcheck-bun) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/healthcheck/bun)

`@nexload-sdk/healthcheck-bun` connects `@nexload-sdk/healthcheck` to the Bun JavaScript runtime and `Bun.serve()` HTTP server metrics.

***

## 10-Second Code Snippet

```ts
import { createHealthManager, shutdownCheck } from "@nexload-sdk/healthcheck";
import {
  bunRuntimeAdapter,
  bunServerMetricsCheck,
  createHealthRoute,
} from "@nexload-sdk/healthcheck-bun";

export const health = createHealthManager({
  service: { name: "bun-service" },
  runtime: bunRuntimeAdapter(),
  checks: [shutdownCheck()],
});

const server = Bun.serve({
  routes: {
    "/livez": createHealthRoute(health, { scope: "liveness", format: "summary" }),
    "/readyz": createHealthRoute(health, { scope: "readiness", format: "summary" }),
  },
  fetch: () => new Response("Not found", { status: 404 }),
});

health.register(bunServerMetricsCheck(server));
```

***

## What You Get

* **Native Bun Runtime Adapter**: Reads process memory and its limit, process uptime, version, revision and platform.
* **Routes for `Bun.serve()`**: `createHealthRoute` and `createMetricsRoute` answer `GET` and `HEAD` with a status code, `no-store` and optional protection.
* **`Bun.serve()` Server Metrics**: Observes pending requests and active WebSocket connections directly from the native Bun server handle.
* **Zero Node Dependencies**: Implemented cleanly against Bun global APIs without unnecessary Node.js polyfills.

***

## Installation & Requirements

```bash
pnpm add @nexload-sdk/healthcheck-bun @nexload-sdk/healthcheck
```

Requires Bun `>=1.0.0`. The `routes` option of `Bun.serve()` needs Bun 1.2.3 or later.

***

## Next Steps

* Explore [Production Guides & Server Recipes](./guides/) for Bun HTTP servers, WebSocket counters, and troubleshooting.
* Check the [API Reference & Signatures](./api/) for all exported checks and adapters.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
