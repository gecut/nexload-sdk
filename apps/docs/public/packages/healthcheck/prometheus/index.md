# Overview & Quick Start

Serialize healthcheck reports into Prometheus text exposition and OpenMetrics format without heavy SDKs.

**Topic:** overview
**Package:** `@nexload-sdk/healthcheck-prometheus` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/prometheus/
**Package:** `@nexload-sdk/healthcheck-prometheus`

**Workspace version:** `4.0.0`

Prometheus and OpenMetrics text serializers for @nexload-sdk/healthcheck reports.

[npm](https://www.npmjs.com/package/@nexload-sdk/healthcheck-prometheus) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/healthcheck/prometheus)

`@nexload-sdk/healthcheck-prometheus` serializes `@nexload-sdk/healthcheck` reports directly into Prometheus text exposition and OpenMetrics format without requiring bloated third-party metric client libraries.

***

## 10-Second Code Snippet

```ts
import { createHealthManager, runtimeInfoCheck } from "@nexload-sdk/healthcheck";
import { toPrometheusText } from "@nexload-sdk/healthcheck-prometheus";

const health = createHealthManager({
  service: { name: "api" },
  checks: [runtimeInfoCheck()],
});

const report = await health.run("all", { profile: "monitoring" });
const body = toPrometheusText(report, { prefix: "shop_api" });

// Content-Type: text/plain; version=0.0.4; charset=utf-8
```

***

## What You Get

* **`toPrometheusText(report, options?)`**: Prometheus text format `0.0.4`, with no dependency on `prom-client`.
* **`toOpenMetricsText(report, options?)`**: OpenMetrics `1.0.0` text, ending with `# EOF`.
* **Status and duration series**: aggregate status, per-check status, per-check duration, run duration, and every collector metric in `report.metrics`.
* **One group per metric**: the samples of a metric stand under one `# TYPE` line, and no two samples are equal.
* **Label allowlist**: only bounded labels are emitted (`service`, `scope`, `check`, `component`, `dependency`, `runtime`, `status`, `error_code`, `collector`, `version`). Other labels are dropped unless you name them in `allowedLabels`.

***

## Installation & Requirements

```bash
pnpm add @nexload-sdk/healthcheck-prometheus @nexload-sdk/healthcheck
```

Requires Node.js `>=22.12.0` or Bun `>=1.0.0`.

***

## Next Steps

* Explore [Production Guides & Scraping Setup](./guides/) for metric names, label conventions, and scraping routes.
* Check the [API Reference & Signatures](./api/) for `prefix`, `defaultLabels`, `allowedLabels` and `includeDescriptions`.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)

[Playground](./playground/)
