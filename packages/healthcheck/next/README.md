# @nexload-sdk/healthcheck-next

**Next.js App Router `GET`/`HEAD` health and metrics route factories for `@nexload-sdk/healthcheck`.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/healthcheck/next/) · [API reference](https://gecut.github.io/nexload-sdk/packages/healthcheck/next/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/healthcheck-next)](https://www.npmjs.com/package/@nexload-sdk/healthcheck-next)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Next.js | Node | Edge](https://img.shields.io/badge/runtime-Next.js%20%7C%20Node%20%7C%20Edge-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Caveats](#caveats)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/healthcheck-next` creates Web Standard `Request` -> `Response` handlers (`createNextHealthRoute`, `createNextMetricsRoute`) for Next.js App Router route files. It solves repetitive `Cache-Control: no-store` headers, HTTP status mapping (`200` vs `503`), Prometheus/OpenMetrics formatting, and fail-closed route protection for diagnostics and metrics endpoints. It is for Next.js App Router services.

`createNextHealthRoute` is `createHealthRoute` of `@nexload-sdk/healthcheck/http`, so the routes behave the same on other servers.

What it is not:

- Not a Pages Router (`pages/api/*`) adapter.
- Not a Next.js middleware or authentication framework.

## Philosophy

- **Fail-closed protection:** Supplying `protect` requires at least one valid policy (bearer token, Basic auth, or IPv4/CIDR allowlist) and throws `HEALTHCHECK_INVALID_CONFIG` at startup if misconfigured.
- **Request time without segment config:** A handler reads the headers of the request before anything else. Next.js therefore never runs a check in a build and never stores the answer, with `cacheComponents` too.
- **Never cached:** Every response sets `cache-control: no-store, max-age=0`, and the `headers` option cannot replace it; report responses also set `x-health-status`, `x-health-scope`, `x-health-duration-ms`, `x-health-service`, and `x-health-instance` when `instanceId` is set. A name outside printable ASCII is percent-encoded there.
- **Constant-time credential checks:** Bearer and Basic auth comparisons use a constant-time byte loop.

## Install

```bash
pnpm add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-next
# or
npm install @nexload-sdk/healthcheck @nexload-sdk/healthcheck-next
# or
yarn add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-next
# or
bun add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-next
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| *(none)* | — | No peer dependencies (`@nexload-sdk/healthcheck` and `@nexload-sdk/healthcheck-prometheus` are direct dependencies) |

## Quick start

```ts
// app/api/health/ready/route.ts
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "readiness",
  format: "json",
});
```

The file exports the handlers and nothing else.

## Usage

### Route segment config

The routes need none. With `cacheComponents: true`, Next.js 16 refuses to build a route file that exports `dynamic`, `revalidate`, `fetchCache`, `runtime` or `dynamicParams` (seen with 16.5.3):

```text
Route segment config "dynamic" is not compatible with `nextConfig.cacheComponents`. Please remove it.
```

Remove these exports. An app without `cacheComponents` may keep `export const runtime = "nodejs"`. It is the default, and a manager that uses `@nexload-sdk/healthcheck-node` does not run on the Edge runtime.

### Health routes and `proxy.ts`

Keep health routes out of the matcher of `proxy.ts`. A login redirect or a locale prefix there answers the probe instead of the route:

```ts
// proxy.ts
export const config = {
  matcher: ["/((?!api/health|api/metrics|_next/static|_next/image).*)"],
};
```

### Budget for a probe that calls the route

Set `budgetMs` below the time limit of the probe, for example 800 for a probe that waits 1000 ms. Checks that are still pending are then reported as `CHECK_TIMEOUT` and the route answers in time:

```ts
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "readiness",
  format: "summary",
  budgetMs: 800,
});
```

### Protected diagnostics route

```ts
// app/api/health/diagnostics/route.ts
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "diagnostics",
  format: "json",
  includeDetails: true,
  protect: {
    bearerToken: process.env.HEALTHCHECK_DIAGNOSTICS_TOKEN,
    trustProxy: true,
    allowCidrs: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"],
  },
});
```

The caller sends `Authorization: Bearer <token>`. A refused request gets `401` with a `WWW-Authenticate` header.

`next build` evaluates the route file, so an unset token stops the build. When the secrets exist only at runtime, set `onMissingToken: "unavailable"`: the route then answers `503` with `HEALTHCHECK_TOKEN_MISSING` and runs no check until the server starts with a token.

```ts
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "diagnostics",
  protect: {
    bearerToken: process.env.HEALTHCHECK_DIAGNOSTICS_TOKEN,
    onMissingToken: "unavailable",
  },
});
```

### Prometheus / OpenMetrics route

```ts
// app/api/metrics/route.ts
import { createNextMetricsRoute } from "@nexload-sdk/healthcheck-next";
import { health } from "@/lib/health";

export const { GET, HEAD } = createNextMetricsRoute(health, {
  format: "prometheus",
  scope: "all",
  prefix: "nexload",
});
```

## API

### Root entry (`@nexload-sdk/healthcheck-next`)

| Export | Kind | Summary |
| --- | --- | --- |
| `createNextHealthRoute` | `function` | Returns `{ GET, HEAD }` route handlers for a `HealthScope` |
| `createNextMetricsRoute` | `function` | Returns `{ GET, HEAD }` handlers emitting `prometheus`, `openmetrics`, or `json` |
| `NextHealthRouteOptions` | `type` | Options for `createNextHealthRoute`, the `HealthRouteOptions` of the core |
| `NextMetricsRouteOptions` | `interface` | Options for `createNextMetricsRoute` |
| `NextHealthRouteProtection` | `type` | Bearer, Basic, IPv4, and CIDR protection policy |

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `HealthScope` (health) / `HealthRunScope` (metrics) | Required (health) / `"all"` (metrics) | Scope passed to `manager.run()` |
| `format` | `"json" \| "summary"` (health) / `"prometheus" \| "openmetrics" \| "json"` (metrics) | `"json"` (health) / Required (metrics) | Response serialization format |
| `httpStatus` (health only) | `HealthHttpStatusPolicy` | `DEFAULT_HTTP_STATUS_POLICY` | Status code of the report. With `STRICT_READINESS_HTTP_STATUS_POLICY` a critical check that is not `ok` gives 503, a failed optional check keeps 200 |
| `includeDetails` (health only) | `boolean \| ((req: Request) => boolean)` | `false` | Controls detail inclusion in JSON responses |
| `protect` | `NextHealthRouteProtection` | `undefined` | Optional fail-closed auth and IPv4 allowlist policy |
| `headers` (health only) | `HeadersInit \| ((report) => HeadersInit)` | `undefined` | Extra response headers. `cache-control` stays as it is |
| `budgetMs` | `number` | no limit | The longest time the run may take. Pending checks are reported as `CHECK_TIMEOUT` |
| `cache` (health only) | `"no-store"` | `"no-store"` | Only `"no-store"` is supported |

Metrics route options also include `prefix` (default `"nexload"`), `defaultLabels`, `allowedLabels` and `includeDescriptions`, as in [healthcheck-prometheus](../prometheus/README.md#configuration). The metrics route uses the `"monitoring"` profile and responds with status 200 for reports; `x-health-status` has the state.

`protect` accepts:

| Field | Type | Description |
| --- | --- | --- |
| `bearerToken` | `string` | Expected as `Authorization: Bearer <token>`. White space around the configured token is ignored, so a token from a file may end with a line break |
| `onMissingToken` | `"throw" \| "unavailable"` | `"throw"` (default) refuses an unset or empty token when the route is created. `"unavailable"` answers 503. Needs the key `bearerToken`, also when its value is `undefined` |
| `basicAuth` | `{ username, password }` | Compared as UTF-8 |
| `allowIps` | `string[]` | IPv4 addresses |
| `allowCidrs` | `string[]` | IPv4 ranges with a prefix of 0 to 32, such as `10.0.0.0/8` |
| `trustProxy` | `boolean` | Must be `true` for `allowIps` and `allowCidrs` |
| `proxyHeader` | `string` | Header with the client address, `"x-forwarded-for"` by default |
| `trustedProxyHops` | `number` | Number of proxies in front of the app, 1 by default |

A request must pass every policy that is set.

## Runtime and compatibility

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `>=22.12.0`.
- **Next.js:** `>=16.4.5 <17.0.0`. The package does not import `next`, so it declares no peer.
- **Runtime:** Uses Web Standard `Request`, `Response`, `Headers`, `TextEncoder`, and `atob`—compatible with the Node.js and Edge runtimes of Next.js. A manager that uses `@nexload-sdk/healthcheck-node` needs the Node.js runtime, the default.

## Caveats

> [!CAUTION]
> IP (`allowIps`) and CIDR (`allowCidrs`) protection require `trustProxy: true` and currently accept IPv4 addresses only. Only enable `trustProxy: true` when `proxyHeader` (default `"x-forwarded-for"`) is set and stripped by your reverse proxy.

> [!IMPORTANT]
> The client address is the entry counted from the right end of the proxy header, not the first one. Proxies append to `X-Forwarded-For`, so entries to the left of the right-most one are supplied by the client and can be forged. `trustedProxyHops` (integer >= 1, default `1`) sets how many proxies you trust; the address is the entry at index `entries.length - trustedProxyHops`. If the header has fewer entries than `trustedProxyHops`, the request is denied. For `CDN -> nginx -> app` set `trustedProxyHops: 2`:
>
> ```ts
> protect: {
>   trustProxy: true,
>   trustedProxyHops: 2,
>   allowCidrs: ["10.0.0.0/8"],
> }
> ```

> [!WARNING]
> `bearerToken` and `basicAuth` cannot be configured together on the same route because they share the `Authorization` header. An empty `protect: {}`, a range without a valid prefix and an address that is not IPv4 throw `HEALTHCHECK_INVALID_CONFIG`.

> [!NOTE]
> With `onMissingToken: "unavailable"` and no token, the 503 comes before the address check, so every caller learns that the token is missing.

## Related packages

- [healthcheck](../core/README.md) — Core `HealthManager` and status policies
- [healthcheck-node](../node/README.md) — Node.js runtime adapter, container limits, TCP and DNS checks
- [healthcheck-prometheus](../prometheus/README.md) — Prometheus and OpenMetrics serializers used by `createNextMetricsRoute`

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/healthcheck-next/skills/`:

- `healthcheck-nextjs-routes` — `skills/healthcheck-nextjs-routes/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
