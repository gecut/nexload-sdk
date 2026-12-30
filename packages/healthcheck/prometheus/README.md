# @nexload-sdk/healthcheck-prometheus

**Zero-dependency Prometheus and OpenMetrics text serializers for `@nexload-sdk/healthcheck` reports.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/healthcheck/prometheus/) · [API reference](https://gecut.github.io/nexload-sdk/packages/healthcheck/prometheus/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/healthcheck-prometheus)](https://www.npmjs.com/package/@nexload-sdk/healthcheck-prometheus)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Bun | Edge | Browser](https://img.shields.io/badge/runtime-Node%20%7C%20Bun%20%7C%20Edge%20%7C%20Browser-lightgrey.svg)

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

`@nexload-sdk/healthcheck-prometheus` serializes a `HealthReport` into Prometheus exposition text (`toPrometheusText`) or OpenMetrics text (`toOpenMetricsText`). It solves exposing `/metrics` endpoints for Prometheus scrapers without requiring `prom-client` or global metric registries. It is for services running `@nexload-sdk/healthcheck` in Node.js, Bun, Next.js, or Edge runtimes.

What it is not:

- Not a `prom-client` wrapper or stateful metric registry.
- Not an HTTP server (pair with `@nexload-sdk/healthcheck-next` `createNextMetricsRoute` or your own framework route).

## Philosophy

- **Zero external dependencies:** Pure string serialization with no `prom-client` dependency.
- **Low-cardinality label allowlist:** Only safe, bounded labels (`service`, `scope`, `check`, `component`, `dependency`, `runtime`, `status`, `error_code`, `collector`, `version`) are emitted; every other label is dropped unless you name it in `allowedLabels`.
- **One group per metric:** All samples of a metric stand together under one `# TYPE` line, and no two samples are equal. A strict parser accepts the page.
- **Collectors over check-local metrics:** Monitoring series come from `report.metrics` (collectors) plus aggregate/per-check status and duration, keeping check-local diagnostic payloads out of time-series storage.

## Install

```bash
pnpm add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-prometheus
# or
npm install @nexload-sdk/healthcheck @nexload-sdk/healthcheck-prometheus
# or
yarn add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-prometheus
# or
bun add @nexload-sdk/healthcheck @nexload-sdk/healthcheck-prometheus
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| *(none)* | — | No peer dependencies (`@nexload-sdk/healthcheck` is a direct dependency) |

## Quick start

```ts
import { toPrometheusText } from "@nexload-sdk/healthcheck-prometheus";

const text = toPrometheusText(report, {
  prefix: "nexload",
  includeDescriptions: true,
});
```

## Usage

### OpenMetrics format

`toOpenMetricsText` appends the required `# EOF\n` terminator for `application/openmetrics-text; version=1.0.0; charset=utf-8` responses:

```ts
import { toOpenMetricsText } from "@nexload-sdk/healthcheck-prometheus";

const body = toOpenMetricsText(report, {
  prefix: "shop_api",
  defaultLabels: { version: "1.2.0" },
});
```

### Emitted series

- `<prefix>_health_status{scope,service,status}` (`1` for active status, `0` otherwise across `ok`, `degraded`, `unhealthy`)
- `<prefix>_health_check_status{check,component,scope,service,status}`
- `<prefix>_health_check_duration_milliseconds{check,component,scope,service}`
- `<prefix>_health_run_duration_milliseconds{scope,service}`
- `<prefix>_<collector_metric_name>{...}` for every metric in `report.metrics` with a value: a number, `true` as `1`, `false` as `0`, and a text as `1`. `null`, `NaN` and infinite values are left out
- `<prefix>_health_export_dropped_samples{scope,service}`, only when samples were left out because another one has the same name and labels. The name is reserved: it replaces a collector metric of that name

### Your own labels

A dropped label can make two samples equal. Then only the first one is written, and the count of the others is in `health_export_dropped_samples`. Name the label to keep both:

```ts
import { toPrometheusText } from "@nexload-sdk/healthcheck-prometheus";

// The collector returns queue.depth with { queue: "mail" } and with { queue: "sms" }.
const page = toPrometheusText(report, { allowedLabels: ["queue"] });
```

Write the name as the collector does. An allowed label `queue-name` is printed as `queue_name`. Allow only labels with few values.

### Metric types

| `type` of the collector metric | Prometheus text | OpenMetrics text |
| --- | --- | --- |
| `gauge` | `gauge` | `gauge` |
| `counter` | `counter` | `counter` when the name ends in `_total` and no value is below 0, else `unknown` |
| `info` | `gauge` | `info` when the name ends in `_info` (or `.info`) and every value is 1, else `unknown` |
| `histogram`, none | `untyped` | `unknown` |

OpenMetrics names a counter or info family without its suffix: `# TYPE nexload_process_cpu_user_seconds counter` stands above the sample `nexload_process_cpu_user_seconds_total`.

## API

### Root entry (`@nexload-sdk/healthcheck-prometheus`)

| Export | Kind | Summary |
| --- | --- | --- |
| `toPrometheusText` | `function` | Serializes `HealthReport` to Prometheus text format (`0.0.4`) |
| `toOpenMetricsText` | `function` | Serializes `HealthReport` to OpenMetrics text format (`1.0.0`, ending with `# EOF`) |
| `PrometheusExportOptions` | `interface` | `{ prefix?, defaultLabels?, allowedLabels?, includeDescriptions? }` |
| `OpenMetricsExportOptions` | `type` | Alias of `PrometheusExportOptions` |

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `prefix` | `string` | `"nexload"` | First part of every metric name. Characters that a name cannot have become `_`; `""` means no prefix |
| `defaultLabels` | `Record<string, string>` | `{}` | Default labels merged into emitted series (filtered by allowlist) |
| `allowedLabels` | `readonly string[]` | `[]` | Label names to write besides the built-in list |
| `includeDescriptions` | `boolean` | `false` | Emits a `# HELP` line for each metric that has a description |

## Runtime and compatibility

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `>=22.12.0`.
- **Runtimes:** Pure TypeScript; runs in Node.js, Bun, Edge, and browsers.

## Caveats

> [!WARNING]
> A label outside the allowlist is dropped, also in `defaultLabels` and in the `metric.labels` of a collector. Watch `health_export_dropped_samples`: above 0, some of your samples are missing.

> [!NOTE]
> Metrics embedded inside individual `check.metrics` objects are not exported as Prometheus series; use a `MetricCollectorDefinition` (`report.metrics`) for Prometheus metrics.

## Related packages

- [healthcheck](../core/README.md) — Core `HealthManager` and `MetricCollectorDefinition`
- [healthcheck-next](../next/README.md) — Next.js App Router `createNextMetricsRoute`
- [healthcheck-otel](../otel/README.md) — OpenTelemetry metric record transforms

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/healthcheck-prometheus/skills/`:

- `healthcheck-monitoring-exporters` — `skills/healthcheck-monitoring-exporters/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
