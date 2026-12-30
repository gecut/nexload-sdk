---
"@nexload-sdk/healthcheck-prometheus": major
"@nexload-sdk/healthcheck-otel": major
"@nexload-sdk/healthcheck-next": major
---

Write one group per metric and one series per value.

Prometheus text, before:

```text
nexload_health_check_status{check="cms",scope="all",service="api",status="ok"} 1
nexload_health_check_duration_milliseconds{check="cms",scope="all",service="api"} 12
nexload_health_check_status{check="db",scope="all",service="api",status="ok"} 1
```

After:

```text
# TYPE nexload_health_check_status gauge
nexload_health_check_status{check="cms",scope="all",service="api",status="ok"} 1
nexload_health_check_status{check="db",scope="all",service="api",status="ok"} 1
# TYPE nexload_health_check_duration_milliseconds gauge
nexload_health_check_duration_milliseconds{check="cms",scope="all",service="api"} 12
```

| | Before | After |
| --- | --- | --- |
| `# TYPE` | never written | one line above the samples of each metric |
| `# HELP` with `includeDescriptions` | all at the top | above the samples of its metric |
| Samples that are equal without a dropped label | all written, and a scraper refuses or loses them | the first one is written, `<prefix>_health_export_dropped_samples` counts the others |
| `prefix: "my-app"` | an invalid name | `my_app_…` |
| `prefix: ""` | names with a leading `_` | no prefix |
| OpenMetrics `counter` and `info` | no type | the family has no `_total` or `_info` in its `# TYPE` line; without that ending in the metric name the type is `unknown` |
| OTel `health.status` and `health.check.status` | an attribute `status` besides the value | no such attribute: `ok` is 1, `degraded` 0.5, `unhealthy` 0 |
| `OtelMetricRecord.value` | number, boolean, text or `null` | a number; `true` is 1, `false` is 0, and a metric without a number has no record |

What to do:

- Compare the text of a scrape test again. The names and labels of the samples are the same, only their order and the `# TYPE` lines differ.
- Name your own labels in the new option `allowedLabels: ["queue"]` when two samples differ only in them.
- Replace a filter on the OTel attribute `status` with a condition on the value, for example `health.check.status < 1`.

A `component` in `defaultLabels` now stays on the samples of a check without a component. A label value that is not text is written as text and no longer stops the page.

`createNextMetricsRoute` takes `allowedLabels` and `includeDescriptions` too.
