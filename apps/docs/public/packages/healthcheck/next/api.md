# API Reference & Compatibility

Public API symbol reference and compatibility matrix for Healthcheck Next.js.

**Topic:** api
**Package:** `@nexload-sdk/healthcheck-next` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/next/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `createNextMetricsRoute`

```ts
createNextMetricsRoute(manager: HealthRouteManager, options: NextMetricsRouteOptions) => HealthRoute
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Serves the report for a monitoring system, at request time like `createNextHealthRoute`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L71)

## Constants

### `createNextHealthRoute`

```ts
createNextHealthRoute(manager: HealthRouteManager, options: NextHealthRouteOptions) => HealthRoute
```

**Exported from:** `@nexload-sdk/healthcheck-next`

`createHealthRoute` of `@nexload-sdk/healthcheck/http`. It reads the request before it runs a check, so the route
is served at request time, with `cacheComponents` too. It needs no `dynamic` or other segment config.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L39)

## Interfaces

### `NextMetricsRouteOptions`

```ts
interface NextMetricsRouteOptions {
  format: "prometheus" | "openmetrics" | "json"
  scope?: HealthRunScope
  protect?: NextHealthRouteProtection
  prefix?: string
  defaultLabels?: Record<string, string>
  /** Label names to write besides the built-in list of `@nexload-sdk/healthcheck-prometheus`. */
  allowedLabels?: readonly string[]
  /** Writes a `# HELP` line for each metric that has a description. */
  includeDescriptions?: boolean
  /** The longest time the run may take. */
  budgetMs?: number
}
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Public interface exported by @nexload-sdk/healthcheck-next.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L21)

## Types

### `NextHealthRouteOptions`

```ts
type NextHealthRouteOptions = HealthRouteOptions;
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Public type exported by @nexload-sdk/healthcheck-next.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L19)

### `NextHealthRouteProtection`

```ts
type NextHealthRouteProtection = HealthRouteProtection;
```

**Exported from:** `@nexload-sdk/healthcheck-next`

Public type exported by @nexload-sdk/healthcheck-next.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts#L17)

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Next.js** | `>=16.4.5 <17.0.0` | App Router. The package does not import `next` |
| **Node.js** | `>=22.12.0` | Node.js Route Handler runtime |
| **Module Format** | ESM only | Native ECMAScript Modules |
| **Side Effects** | `false` | Fully tree-shakeable |
