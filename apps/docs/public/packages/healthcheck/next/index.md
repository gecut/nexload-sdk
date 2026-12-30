# Overview & Quick Start

Production-ready no-store, zero-cache health and readiness route handlers for Next.js App Router.

**Topic:** overview
**Package:** `@nexload-sdk/healthcheck-next` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/next/
**Package:** `@nexload-sdk/healthcheck-next`

**Workspace version:** `3.2.0`

Next.js App Router route factories for @nexload-sdk/healthcheck.

[npm](https://www.npmjs.com/package/@nexload-sdk/healthcheck-next) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/healthcheck/next)

`@nexload-sdk/healthcheck-next` binds `@nexload-sdk/healthcheck` to Next.js App Router Route Handlers. It sends `Cache-Control: no-store, max-age=0` with every response, maps status codes to Kubernetes expectations, and provides token-based proxy protection.

***

## 10-Second Code Snippet

```ts
// app/api/health/route.ts
import { createHealthManager } from "@nexload-sdk/healthcheck";
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";

const health = createHealthManager({
  service: { name: "web-storefront" },
});

export const dynamic = "force-dynamic";

export const { GET } = createNextHealthRoute(health, {
  scope: "readiness",
});
```

***

## What You Get

* **Next.js App Router Handlers**: Export `GET` and `HEAD` handlers for the App Router of Next.js `>=16.4.5 <17.0.0`.
* **No Caching**: Every response, a refused one too, has `Cache-Control: no-store, max-age=0`, so a CDN and a browser keep no copy. Do not replace this header through the `headers` option. Export `dynamic = "force-dynamic"` from the route file, because a header does not stop Next.js from rendering a route at build time.
* **HTTP Status Code Mapping**: Returns `200 OK` for `"ok"` and `"degraded"`, and `503 Service Unavailable` for `"unhealthy"`.
* **Diagnostics Authorization**: Protect operational details behind Bearer tokens or secret headers when exposing internal metrics.

***

## Installation & Requirements

```bash
pnpm add @nexload-sdk/healthcheck-next @nexload-sdk/healthcheck next
```

With alternative package managers:

```bash
# npm
npm install @nexload-sdk/healthcheck-next @nexload-sdk/healthcheck next

# bun
bun add @nexload-sdk/healthcheck-next @nexload-sdk/healthcheck next
```

Requires Next.js `>=16.4.5 <17.0.0` and Node.js `>=22.12.0`.

***

## Next Steps

* Explore [Production Guides & Route Recipes](./guides/) for liveness vs readiness routes, proxy authorization, and troubleshooting.
* Check the [API Reference & Signatures](./api/) for all exported route creators and options.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
