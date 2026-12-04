---
name: healthcheck-bun
description: "Use when wiring @nexload-sdk/healthcheck into a Bun service with @nexload-sdk/healthcheck-bun: bunRuntimeAdapter, bunRuntimeInfoCheck, bunServerMetricsCheck, health routes inside a Bun.serve fetch handler, scope choice, and the memory and cgroup limits of the Bun adapter. Not for Node containers (healthcheck-container-resources) or Next.js routes."
metadata:
  package: "@nexload-sdk/healthcheck-bun"
  audience: consumer
---

# Healthcheck Bun

## Purpose

Run `@nexload-sdk/healthcheck` inside a Bun HTTP service with the Bun runtime adapter and Bun-specific diagnostics checks, without inventing route or container behavior the package does not have.

## Trigger boundary

- Use for `bunRuntimeAdapter`, `bunRuntimeInfoCheck`, `bunServerMetricsCheck`, `BunServerLike`, and health endpoints served from a `Bun.serve` `fetch` handler.
- Do not use for cgroup or container limits: the Bun adapter does not read them; use `healthcheck-container-resources` with `@nexload-sdk/healthcheck-node` when the service also runs Node.
- Compose with `healthcheck-core` for manager scopes and criticality, `healthcheck-custom-checks` for new checks, and `healthcheck-diagnostics-security` before exposing diagnostics.

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/healthcheck-bun/`, using its `README.md` for behavior and its `dist/**/*.d.ts` for the exported API. Use the `packages/` paths only when working inside nexload-sdk itself.

Inside the repository, `packages/healthcheck/bun/src/index.ts` is the whole package (one file, no tests yet) and `packages/healthcheck/bun/README.md` documents it. Core manager and serializer behavior comes from `@nexload-sdk/healthcheck`.

## Required inspection

Read the package README and `src/index.ts`, the consuming service's `Bun.serve` setup, and which scopes its orchestrator probes (liveness, readiness, startup).

## Decision flow

1. Pass `runtime: bunRuntimeAdapter()` to `createHealthManager` once, at module scope.
2. Add `bunRuntimeInfoCheck()` and `bunServerMetricsCheck(server)` only for `diagnostics`; both default to `scopes: ["diagnostics"]` and `critical: false`. Keep them out of liveness.
3. Pass the object `Bun.serve()` returns to `bunServerMetricsCheck`. It reads `pendingRequests` and `pendingWebSockets` at run time and reports `null` when a field is absent.
4. Route health paths inside the service's own `fetch` handler: call `health.run(scope)`, map the aggregate status with `statusToHttpStatus`, and serialize with `toHealthJson` or `stringifyHealthJson`. The package ships no route handler.
5. Do not add `memoryCheck()` for container limits: this adapter sets `totalBytes`, `constrainedBytes`, `availableBytes`, `usedRatio` and `availableRatio` to `null`, so `memoryCheck()` reports `degraded`.

## Implementation workflow

1. Create one manager module that owns the adapter and checks.
2. Create the server, then register `bunServerMetricsCheck(server)` with that server object.
3. Serve `/health/live`, `/health/ready` and, behind protection, `/health/diagnostics` from `fetch`, with `Cache-Control: no-store`.
4. On SIGTERM, call `health.setShutdownState(true)` before `server.stop()` so readiness fails first.
5. Test with a fake `BunServerLike` object; no real server is needed.

## Invariants

- Check names are `bun.runtime` and `bun.server.metrics`.
- `bunRuntimeInfoCheck` returns `ok` only when the runtime name is `bun`; otherwise `degraded`.
- `bunServerMetricsCheck` always returns `ok`; it reports load, it does not judge it.
- The adapter reads `globalThis.Bun` and `globalThis.process` defensively and never throws when they are missing.
- Memory comes from `process.memoryUsage()` when present (`source: "process"`), else `source: "none"`.

## Security and edge cases

Runtime version, revision, pid and server load are diagnostics data: serve them only on a protected route. Default JSON serialization already omits details; opt in to details only for that route.

## Verification

Inside the repository: `pnpm -C packages/healthcheck/bun build` and `pnpm -C packages/healthcheck/bun lint`. In a consumer service: request each health path and assert HTTP status, `no-store`, and that diagnostics fields are absent from public routes.

## Handoff requirements

Report the scopes each route runs, which checks are registered where, how diagnostics are protected, the shutdown order, and that container memory limits are not measured by this adapter.
