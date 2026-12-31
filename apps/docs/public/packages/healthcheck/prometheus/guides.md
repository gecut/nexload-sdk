# Production Guides & Recipes

Configuring Prometheus endpoints, metric labels, Grafana alerts, and troubleshooting.

**Topic:** guides
**Package:** `@nexload-sdk/healthcheck-prometheus` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/prometheus/guides/
## Exposing the `/metrics` Endpoint

In Next.js, use `createNextMetricsRoute` from `@nexload-sdk/healthcheck-next`. In any other framework that speaks `Request` and `Response`, use `createMetricsRoute` of the core:

```ts
import { createMetricsRoute } from "@nexload-sdk/healthcheck/http";
import { toPrometheusText } from "@nexload-sdk/healthcheck-prometheus";

import { health } from "@/lib/health";

export const { GET, HEAD } = createMetricsRoute(health, {
  contentType: "text/plain; version=0.0.4; charset=utf-8",
  serialize: (report) => toPrometheusText(report, {
    prefix: "shop_api",
    defaultLabels: { version: "1.2.0" },
    includeDescriptions: true,
  }),
  protect: { bearerToken: process.env.METRICS_TOKEN },
});
```

The route runs the scope `"all"` and answers with status 200 for every report, so the scraper keeps the series of a failing service. For OpenMetrics, call `toOpenMetricsText` with the same options and set `contentType` to `application/openmetrics-text; version=1.0.0; charset=utf-8`.

***

## Options

| Option | Type | Default | Description |
|---|---|---|---|
| `prefix` | `string` | `"nexload"` | First part of every metric name. Characters that a name cannot have become `_`. |
| `defaultLabels` | `Record<string, string>` | `{}` | Labels added to every series. Labels outside the allowlist are dropped. |
| `allowedLabels` | `readonly string[]` | `[]` | Label names to write besides the built-in list. |
| `includeDescriptions` | `boolean` | `false` | Emits `# HELP` lines. |

***

## Emitted Series

| Series | Labels | Value |
|---|---|---|
| `<prefix>_health_status` | `scope`, `service`, `status` | `1` for the active status, `0` for the other two. |
| `<prefix>_health_check_status` | `check`, `component`, `scope`, `service`, `status` | Same encoding, per check. |
| `<prefix>_health_check_duration_milliseconds` | `check`, `component`, `scope`, `service` | Duration of each check. |
| `<prefix>_health_run_duration_milliseconds` | `scope`, `service` | Duration of the whole run. |
| `<prefix>_<collector_metric_name>` | from the collector | Every metric in `report.metrics` with a value. A text counts as `1`; `null`, `NaN` and infinite values are left out. |
| `<prefix>_health_export_dropped_samples` | `scope`, `service` | Samples left out because another one has the same name and labels. Only present above 0. |

***

## Types

Each metric has one `# TYPE` line above its samples:

```text
# TYPE nexload_process_cpu_user_seconds_total counter
nexload_process_cpu_user_seconds_total{scope="all",service="api"} 1.5
```

A collector metric without a `type`, and a `histogram`, is `untyped` (`unknown` in OpenMetrics). OpenMetrics also asks for the name: a `counter` must end in `_total` and an `info` metric in `_info`, or they are written as `unknown`. Its `# TYPE` line then has the name without that ending.

***

## Troubleshooting & Common Pitfalls

### 1. Prometheus Scraper Reports `text format parse error`

Send the content type that matches the function you called: `text/plain; version=0.0.4` for `toPrometheusText`, `application/openmetrics-text; version=1.0.0` for `toOpenMetricsText`.

### 2. A Label Does Not Appear

Only the allowlisted labels are emitted. Name your own in `allowedLabels`, as the collector writes them. Do not use user IDs or request IDs as labels; put static service data in `defaultLabels`.

### 3. A Series Is Missing

A dropped label can make two samples equal. The first one is written, and `health_export_dropped_samples` counts the others. Allow the label that tells them apart:

```ts
const body = toPrometheusText(report, { allowedLabels: ["queue"] });
```
