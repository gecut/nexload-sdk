# healthcheck-bun — Optimization

Production choices for @nexload-sdk/healthcheck-bun.

**Topic:** optimization
**Package:** `@nexload-sdk/healthcheck-bun` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/bun/optimization/
## Interpret missing memory limits

The Bun adapter compares the memory of its process with the limit that Bun reports. Without a limit the ratios are `null` and the memory check is `ok`. A limit that equals the memory of the host also counts as no limit.

## Restrict diagnostic routes

Protect endpoints that expose Bun runtime and server metrics.

## Keep runtime metrics in diagnostics

`bunRuntimeInfoCheck` and `bunServerMetricsCheck` default to diagnostics and are noncritical.

## Use the Bun runtime

This adapter is designed for Bun. It reads no Linux cgroup files, so it knows no CPU limit and no usage of other processes in the container.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/bun/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/bun/src/index.ts).
