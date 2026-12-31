# API Reference & Compatibility

Public API symbol reference and compatibility matrix for Healthcheck Payload.

**Topic:** api
**Package:** `@nexload-sdk/healthcheck-payload` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/payload/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `payloadHealthCheck`

```ts
payloadHealthCheck(payload: PayloadLike, options: PayloadHealthCheckOptions) => HealthCheckDefinition<string>
```

**Exported from:** `@nexload-sdk/healthcheck-payload`

Public function exported by @nexload-sdk/healthcheck-payload.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/payload/src/index.ts#L39)

## Interfaces

### `PayloadHealthCheckOptions`

```ts
interface PayloadHealthCheckOptions {
  /** Defaults to `"payload"`. Give each check of a manager its own name. */
  name?: string
  collection: string
  limit?: number
  timeoutMs?: number
  where?: Record<string, unknown>
  depth?: number
  /** Without it, the query makes no count and `totalDocs` is `null`. */
  expectedMinDocuments?: number
  scopes?: readonly HealthScope[]
  /** Defaults to `{ readiness: true, diagnostics: false }`. */
  critical?: boolean | Partial<Record<HealthScope, boolean>>
}
```

**Exported from:** `@nexload-sdk/healthcheck-payload`

Public interface exported by @nexload-sdk/healthcheck-payload.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/payload/src/index.ts#L11)

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Node.js** | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | Tested on Node 22 and 24 |
| **Payload CMS** (`payload`) | `>=3.95.0 <4.0.0` | Type-checked with 3.97.0 |
| **Module Format** | ESM only | Native ECMAScript Modules |
| **Side Effects** | `false` | Fully tree-shakeable |
