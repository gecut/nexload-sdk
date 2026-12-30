# Exporter contracts

## Shared boundary

Prometheus and OTel accept an existing `HealthReport`. Neither creates a manager, runs a check, collects metrics, or sends telemetry.

Both emit built-in health status and duration records from report/check fields. Custom series come from `report.metrics`, which collectors populate. `check.metrics` remains JSON/report-local and is intentionally not flattened into monitoring output.

## Prometheus

`toPrometheusText(report, options)` supports:

- `prefix`, default `nexload`;
- `defaultLabels`;
- `allowedLabels`, added to the built-in list;
- `includeDescriptions`.

Built-ins include aggregate status one-hot series, per-check status one-hot series, check duration, and run duration. Collector metrics are appended.

Finite numbers remain numeric, booleans map to 1/0, strings map to 1, and null/non-finite values are omitted.

All samples of a metric stand together under `# HELP` (when enabled and described) and `# TYPE`. The type of the first metric with a name counts: `counter` and `gauge` stay, `info` is written as `gauge`, `histogram` and no type as `untyped`. Samples with the same name and labels are written once, and `<prefix>_health_export_dropped_samples` counts the rest; it exists only above 0.

`toOpenMetricsText` differs in three points: the family of a counter is named without `_total` and that of an info metric without `_info`; `histogram`, no type, a counter or info metric without its suffix, a counter below 0 and an info metric with a value other than 1 are `unknown`; the text ends with `# EOF`.

## OpenTelemetry records

`toOtelResourceAttributes` maps service, deployment, instance, runtime, platform, and architecture attributes; absent optional values become `unknown`.

`toOtelMetricRecords` maps status values as ok=1, degraded=0.5, unhealthy=0. It emits aggregate/check status and durations, then report metrics. Collector name, unit, type, observedAt, and labels are preserved. `value` is a number: true is 1 and false is 0, and a metric with a text, null or non-finite value has no record.

`health.status` and `health.check.status` have no `status` attribute, so a new status updates the series.

These records are SDK-friendly plain data, not OTel instruments. The caller must choose instruments, temporality, aggregation, exporter, and provider lifecycle.

## Non-contract assumptions

Do not claim check-local metrics are exported, histograms are synthesized, or OTel labels are sanitized.
