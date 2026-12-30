# API Reference & Compatibility

Public API symbol reference and compatibility matrix for Healthcheck Prometheus.

**Topic:** api
**Package:** `@nexload-sdk/healthcheck-prometheus` v3.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/prometheus/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `toOpenMetricsText`

```ts
toOpenMetricsText(report: HealthReport, options?: OpenMetricsExportOptions) => string
```

**Exported from:** `@nexload-sdk/healthcheck-prometheus`

Writes a report in the OpenMetrics text format 1.0.0, up to and with `# EOF`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/prometheus/src/index.ts#L344)

### `toPrometheusText`

```ts
toPrometheusText(report: HealthReport, options?: PrometheusExportOptions) => string
```

**Exported from:** `@nexload-sdk/healthcheck-prometheus`

Writes a report in the Prometheus text format 0.0.4: one group of lines per metric, with its `# TYPE`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/prometheus/src/index.ts#L333)

## Interfaces

### `PrometheusExportOptions`

```ts
interface PrometheusExportOptions {
  /** First part of every metric name, `"nexload"` by default. Characters a name cannot have become `_`. */
  prefix?: string
  /** Labels of every sample. Only names of the built-in list and of `allowedLabels` are written. */
  defaultLabels?: Record<string, string>
  /**
   * Label names to write besides the built-in list. Every other label is dropped. Samples that are equal
   * without it are written once, and `health_export_dropped_samples` counts the others.
   */
  allowedLabels?: readonly string[]
  /** Writes a `# HELP` line for each metric that has a description. */
  includeDescriptions?: boolean
}
```

**Exported from:** `@nexload-sdk/healthcheck-prometheus`

Public interface exported by @nexload-sdk/healthcheck-prometheus.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/prometheus/src/index.ts#L3)

## Types

### `OpenMetricsExportOptions`

```ts
type OpenMetricsExportOptions = PrometheusExportOptions;
```

**Exported from:** `@nexload-sdk/healthcheck-prometheus`

Public type exported by @nexload-sdk/healthcheck-prometheus.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/prometheus/src/index.ts#L17)

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Node.js** | `>=22.12.0` | Tested on Node 22 and 24 |
| **Bun** | `>=1.0.0` | Verified on Bun 1.1+ |
| **Module Format** | ESM only | Native ECMAScript Modules |
| **Side Effects** | `false` | Fully tree-shakeable |
