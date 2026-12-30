---
name: healthcheck-bun
description: "Use when wiring @nexload-sdk/healthcheck into a Bun service with @nexload-sdk/healthcheck-bun: bunRuntimeAdapter, bunRuntimeInfoCheck, bunServerMetricsCheck, createHealthRoute in Bun.serve, scope choice, shutdown, and what the Bun adapter knows of memory limits. Not for Node containers (healthcheck-container-resources) or Next.js routes."
metadata:
  package: "@nexload-sdk/healthcheck-bun"
  audience: consumer
---

# Healthcheck Bun

## Purpose

Run `@nexload-sdk/healthcheck` inside a Bun HTTP service with the Bun runtime adapter and Bun-specific diagnostics checks, without inventing container or signal behavior the package does not have.

## Trigger boundary

- Use for `bunRuntimeAdapter`, `bunRuntimeInfoCheck`, `bunServerMetricsCheck`, `BunServerLike`, and health endpoints of `Bun.serve` with `createHealthRoute` and `createMetricsRoute`.
- Do not use for CPU limits or the usage of a whole container: the Bun adapter reads no cgroup files; use `healthcheck-container-resources` with `@nexload-sdk/healthcheck-node` when the service also runs Node.
- Compose with `healthcheck-core` for manager scopes and criticality, `healthcheck-custom-checks` for new checks, and `healthcheck-diagnostics-security` before exposing diagnostics.

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/healthcheck-bun/`, using its `README.md` for behavior and its `dist/**/*.d.ts` for the exported API. Use the `packages/` paths only when working inside nexload-sdk itself.

Inside the repository, `packages/healthcheck/bun/src/index.ts` is the whole package, `packages/healthcheck/bun/test/` its tests, and `packages/healthcheck/bun/README.md` documents it. Core manager, serializer and route behavior comes from `@nexload-sdk/healthcheck`.

## Required inspection

Read the package README and `src/index.ts`, the consuming service's `Bun.serve` setup, and which scopes its orchestrator probes (liveness, readiness, startup).

## Decision flow

1. Pass `runtime: bunRuntimeAdapter()` to `createHealthManager` once, at module scope.
2. Add `bunRuntimeInfoCheck()` and `bunServerMetricsCheck(server)` only for `diagnostics`; both default to `scopes: ["diagnostics"]` and `critical: false`. Keep them out of liveness.
3. Pass the object `Bun.serve()` returns to `bunServerMetricsCheck`. It reads `pendingRequests` and `pendingWebSockets` at run time and reports `null` when a field is absent.
4. Serve health paths with `createHealthRoute(health, { scope })` of this package in `Bun.serve({ routes })` (Bun 1.2.3 or later). In a `fetch` handler call `route.GET(request)` or `route.HEAD(request)`. Do not write the status mapping, headers or protection yourself.
5. `memoryCheck()` compares the memory of this process with the limit that Bun reports. Without a limit it is `ok` with `null` ratios; a limit equal to the host memory also counts as none.

## Implementation workflow

1. Create one manager module that owns the adapter and checks.
2. Create the routes and the server, then call `health.register(bunServerMetricsCheck(server))` with that server object.
3. Serve `/health/live`, `/health/ready` and, with `protect`, `/health/diagnostics`.
4. On SIGTERM, call `health.setShutdownState(true)`, keep serving until the load balancer has seen a failed readiness probe, then call `server.stop()`. `shutdownSignals` throws with this adapter.
5. Test checks with a fake `BunServerLike` object, and a route by calling `GET(new Request(url))`; no real server is needed.

## Invariants

- Check names are `bun.runtime` and `bun.server.metrics`.
- `bunRuntimeInfoCheck` returns `ok` only when the runtime name is `bun`; otherwise `degraded`.
- `bunServerMetricsCheck` always returns `ok`; it reports load, it does not judge it.
- The adapter reads `globalThis.Bun` and `globalThis.process` defensively and never throws when they are missing.
- Memory comes from `process.memoryUsage()` and the limit from `process.constrainedMemory()`: `source` is `"process"` with a limit, `"process-memory"` without one, and `"none"` without memory data.
- `createHealthRoute` and `createMetricsRoute` are the functions of `@nexload-sdk/healthcheck/http`.

## Security and edge cases

Runtime version, revision, pid and server load are diagnostics data: serve them only on a protected route. Default JSON serialization already omits details; opt in to details only for that route.

## Verification

Inside the repository: `pnpm exec turbo run build lint test --filter=@nexload-sdk/healthcheck-bun`. The tests on the real runtime are skipped where `bun` is not installed. In a consumer service: request each health path and assert HTTP status, `no-store`, and that diagnostics fields are absent from public routes.

## Handoff requirements

Report the scopes each route runs, which checks are registered where, how diagnostics are protected, the shutdown order, and that this adapter knows no CPU limit and no usage of other processes in the container.
