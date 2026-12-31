# API Reference & Compatibility

Public API symbol reference and runtime compatibility matrix for Healthcheck Bun.

**Topic:** api
**Package:** `@nexload-sdk/healthcheck-bun` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/bun/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `bunRuntimeAdapter`

```ts
bunRuntimeAdapter() => RuntimeAdapter
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Public function exported by @nexload-sdk/healthcheck-bun.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/bun/src/index.ts#L44)

### `bunRuntimeInfoCheck`

```ts
bunRuntimeInfoCheck(options?: { scopes?: readonly HealthScope[]; }) => HealthCheckDefinition<"bun.runtime">
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Public function exported by @nexload-sdk/healthcheck-bun.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/bun/src/index.ts#L64)

### `bunServerMetricsCheck`

```ts
bunServerMetricsCheck(server: BunServerLike, options?: { scopes?: readonly HealthScope[]; }) => HealthCheckDefinition<"bun.server.metrics">
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Public function exported by @nexload-sdk/healthcheck-bun.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/bun/src/index.ts#L81)

### `createHealthRoute`

```ts
createHealthRoute(manager: HealthRouteManager, options: HealthRouteOptions) => HealthRoute
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Serves the report of a scope. The handler reads the headers of the request before it does anything else, so
Next.js serves the route at request time, with `cacheComponents` too, and no segment config is needed.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L139)

### `createMetricsRoute`

```ts
createMetricsRoute(manager: HealthRouteManager, options: MetricsRouteOptions) => HealthRoute
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Serves a report for a monitoring system. The status is `200` for every report: `x-health-status` tells its state.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L186)

## Interfaces

### `BunServerLike`

```ts
interface BunServerLike {
  pendingRequests?: number
  pendingWebSockets?: number
  subscriberCount?: (topic: string) => number
}
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Public interface exported by @nexload-sdk/healthcheck-bun.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/bun/src/index.ts#L24)

### `HealthRoute`

```ts
interface HealthRoute {
  GET: (request: Request) => Promise<Response>
  /** The status and headers of `GET` without a body. */
  HEAD: (request: Request) => Promise<Response>
}
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Web-standard handlers. They fit a Next.js route file and the `routes` of `Bun.serve`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L16)

### `HealthRouteOptions`

```ts
interface HealthRouteOptions {
  scope: HealthScope
  format?: "json" | "summary"
  httpStatus?: HealthHttpStatusPolicy
  /** For the `json` format. */
  includeDetails?: boolean | ((request: Request) => boolean)
  protect?: HealthRouteProtection
  /** Added to the answer. `cache-control` is always `no-store`. */
  headers?: HeadersInit | ((report: HealthReport) => HeadersInit)
  cache?: "no-store"
  /**
   * The longest time the run may take. Checks that are still pending are reported as `CHECK_TIMEOUT`.
   * Keep it below the time limit of the probe that calls the route.
   */
  budgetMs?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Public interface exported by @nexload-sdk/healthcheck-bun.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L24)

### `HealthRouteProtection`

```ts
interface HealthRouteProtection {
  /** Expected as `Authorization: Bearer <token>`. White space around the configured token is ignored. */
  bearerToken?: string | undefined
  /**
   * What an unset or empty `bearerToken` does. `"throw"`, the default, refuses it when the route is created.
   * `"unavailable"` answers each request with `503` and runs no check, for a build without the secrets of the runtime.
   * Needs the key `bearerToken`, also when its value is `undefined`.
   */
  onMissingToken?: "throw" | "unavailable"
  basicAuth?: {
    username: string
    password: string
  }
  /** IPv4 ranges such as `10.0.0.0/8`. Needs `trustProxy`. */
  allowCidrs?: readonly string[]
  /** IPv4 addresses. Needs `trustProxy`. */
  allowIps?: readonly string[]
  trustProxy?: boolean
  proxyHeader?: "x-forwarded-for" | "x-real-ip" | string
  trustedProxyHops?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Who may read a route. A request must pass every policy that is set.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/protection.ts#L5)

### `MetricsRouteOptions`

```ts
interface MetricsRouteOptions {
  contentType: string
  serialize: (report: HealthReport) => string
  /** `"all"` by default. */
  scope?: HealthRunScope
  protect?: HealthRouteProtection
  /** The longest time the run may take. */
  budgetMs?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Public interface exported by @nexload-sdk/healthcheck-bun.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L41)

## Types

### `HealthRouteManager`

```ts
type HealthRouteManager = Pick<HealthManager, "run">;
```

**Exported from:** `@nexload-sdk/healthcheck-bun`

Public type exported by @nexload-sdk/healthcheck-bun.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/core/src/route/route.ts#L22)

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Bun** | `>=1.0.0` | Verified on Bun 1.1+ |
| **Node.js** | `>=22.12.0` | For tools that load the package outside Bun |
| **Module Format** | ESM only | Native ECMAScript Modules |
| **Side Effects** | `false` | Fully tree-shakeable |
