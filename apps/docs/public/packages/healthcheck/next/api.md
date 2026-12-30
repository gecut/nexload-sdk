# API Reference & Compatibility

Public API symbol reference and compatibility matrix for Healthcheck Next.js.

**Topic:** api
**Package:** `@nexload-sdk/healthcheck-next` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/next/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `createNextHealthRoute`

```ts
createNextHealthRoute(manager: HealthManager, options: NextHealthRouteOptions) => { GET: (request: Request) => Promise<Response>; HEAD: (request: Request) => Promise<Response>; }
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Public function exported by @nexload-sdk/healthcheck-next.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L301)

### `createNextMetricsRoute`

```ts
createNextMetricsRoute(manager: HealthManager, options: NextMetricsRouteOptions) => { GET: (request: Request) => Promise<Response>; }
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Public function exported by @nexload-sdk/healthcheck-next.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L355)

## Interfaces

### `NextHealthRouteOptions`

```ts
interface NextHealthRouteOptions {
  scope: HealthScope
  format?: "json" | "summary"
  httpStatus?: HealthHttpStatusPolicy
  includeDetails?: boolean | ((request: Request) => boolean)
  protect?: NextHealthRouteProtection
  headers?: HeadersInit | ((report: HealthReport) => HeadersInit)
  cache?: "no-store"
}
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Public interface exported by @nexload-sdk/healthcheck-next.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L33)

### `NextHealthRouteProtection`

```ts
interface NextHealthRouteProtection {
  bearerToken?: string
  basicAuth?: {
    username: string
    password: string
  }
  allowCidrs?: readonly string[]
  allowIps?: readonly string[]
  trustProxy?: boolean
  proxyHeader?: "x-forwarded-for" | "x-real-ip" | string
  trustedProxyHops?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Public interface exported by @nexload-sdk/healthcheck-next.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L20)

### `NextMetricsRouteOptions`

```ts
interface NextMetricsRouteOptions {
  format: "prometheus" | "openmetrics" | "json"
  scope?: HealthRunScope
  protect?: NextHealthRouteProtection
  prefix?: string
  defaultLabels?: Record<string, string>
}
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Public interface exported by @nexload-sdk/healthcheck-next.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L43)

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Next.js** | `>=16.4.5 <17.0.0` | App Router. The package does not import `next` |
| **Node.js** | `>=22.12.0` | Node.js Route Handler runtime |
| **Module Format** | ESM only | Native ECMAScript Modules |
| **Side Effects** | `false` | Fully tree-shakeable |
