# Overview & Quick Start

Production-ready no-store, zero-cache health and readiness route handlers for Next.js App Router.

**Topic:** overview
**Package:** `@nexload-sdk/healthcheck-next` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/next/
**Package:** `@nexload-sdk/healthcheck-next`

**Workspace version:** `3.2.0`

Next.js App Router route factories for @nexload-sdk/healthcheck.

[npm](https://www.npmjs.com/package/@nexload-sdk/healthcheck-next) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/healthcheck/next)

`@nexload-sdk/healthcheck-next` binds `@nexload-sdk/healthcheck` to Next.js App Router Route Handlers. It sends `Cache-Control: no-store, max-age=0` with every response, maps the report to a status code, and protects a route with a token, basic authentication or an IPv4 allowlist.

***

## 10-Second Code Snippet

```ts
// app/api/health/route.ts
import { createHealthManager } from "@nexload-sdk/healthcheck";
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";

const health = createHealthManager({
  service: { name: "web-storefront" },
});

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "readiness",
});
```

The route needs no segment config, with and without `cacheComponents`.

***

## What You Get

* **Next.js App Router Handlers**: Export `GET` and `HEAD` handlers for the App Router of Next.js `>=16.4.5 <17.0.0`.
* **No Caching**: Every response, a refused one too, has `Cache-Control: no-store, max-age=0`, so a CDN and a browser keep no copy. The `headers` option cannot replace it.
* **Request Time**: A handler reads the request before it runs a check, so Next.js runs no check in a build and stores no answer.
* **HTTP Status Code Mapping**: Returns `200 OK` for `"ok"` and `"degraded"`, and `503 Service Unavailable` for `"unhealthy"`. With `STRICT_READINESS_HTTP_STATUS_POLICY` a degraded critical check gives 503 too.
* **Diagnostics Authorization**: Protect diagnostics and metrics with a bearer token, basic authentication or an IPv4 allowlist.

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
