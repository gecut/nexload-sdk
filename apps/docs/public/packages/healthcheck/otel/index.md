# Overview & Quick Start

Export healthcheck reports as OpenTelemetry metrics, log attributes, and span metadata.

**Topic:** overview
**Package:** `@nexload-sdk/healthcheck-otel` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/otel/
**Package:** `@nexload-sdk/healthcheck-otel`

**Workspace version:** `4.0.0`

OpenTelemetry-friendly transforms for @nexload-sdk/healthcheck reports.

[npm](https://www.npmjs.com/package/@nexload-sdk/healthcheck-otel) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/healthcheck/otel)

`@nexload-sdk/healthcheck-otel` converts a `@nexload-sdk/healthcheck` report into OpenTelemetry resource attributes and plain metric records. It has no dependency on any `@opentelemetry/*` package, so you feed the output to the SDK or exporter you already run.

***

## 10-Second Code Snippet

```ts
import { createHealthManager, runtimeInfoCheck } from "@nexload-sdk/healthcheck";
import { toOtelMetricRecords, toOtelResourceAttributes } from "@nexload-sdk/healthcheck-otel";

const health = createHealthManager({
  service: { name: "api", version: "1.0.0" },
  checks: [runtimeInfoCheck()],
});

const report = await health.run("diagnostics");
const resourceAttributes = toOtelResourceAttributes(report);
const records = toOtelMetricRecords(report);
```

***

## What You Get

* **`toOtelResourceAttributes(report)`**: `service.name`, `service.version`, `deployment.environment.name`, `service.instance.id`, `process.runtime.name`, `process.runtime.version`, `host.arch` and `os.type`. A missing value becomes `"unknown"`.
* **`toOtelMetricRecords(report)`**: `health.status`, `health.run.duration_ms`, `health.check.status`, `health.check.duration_ms`, plus every collector metric in `report.metrics`.
* **Numeric status encoding**: `ok` is `1`, `degraded` is `0.5`, `unhealthy` is `0`. The status is not an attribute, so each series keeps its attributes.
* **Numbers only**: `value` is a number, and a metric without one has no record.
* **No SDK dependency**: the functions return plain objects. The package does not create spans, meters or OTLP requests.

***

## Installation & Requirements

```bash
pnpm add @nexload-sdk/healthcheck-otel @nexload-sdk/healthcheck
```

Requires Node.js `>=22.12.0` or Bun `>=1.0.0`.

***

## Next Steps

* Explore [Production Guides & OTel Recipes](./guides/) to record the output with your own OpenTelemetry SDK.
* Check the [API Reference & Signatures](./api/) for the two functions and the `OtelMetricRecord` shape.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)

[Playground](./playground/)
