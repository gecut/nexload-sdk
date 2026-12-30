# App Router playbook

## Server-only manager

Create the manager in one server-only module and import it from every route. Do not instantiate a manager per request; that repeats registration, shares no running check between requests, and loses the shutdown state.

`shutdownCheck()` needs the shutdown state. Set `shutdownSignals: ["SIGTERM"]` with `nodeRuntimeAdapter()`, or call `setShutdownState(true)`. The option does not hold the process up: whoever closes the server decides how long readiness can still answer.

Register Node/container checks with the Node runtime adapter in that module. Core does not access process APIs directly.

## Route module

The file exports the handlers and nothing else:

```ts
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";
import { healthManager } from "@/server/health";

export const { GET, HEAD } = createNextHealthRoute(healthManager, {
  scope: "readiness",
  format: "summary",
  budgetMs: 800,
});
```

Next.js 16 with `cacheComponents: true` stops the build at `dynamic`, `revalidate`, `fetchCache`, `runtime` or `dynamicParams` in a route file: `Route segment config "dynamic" is not compatible with nextConfig.cacheComponents. Please remove it.` Delete the export. The factory reads the headers of the request before anything else, so Next.js stops a prerender there: no check runs in the build and no answer is stored.

An app without `cacheComponents` may keep `runtime = "nodejs"`, the default. A manager with `@nexload-sdk/healthcheck-node` does not run on the Edge runtime.

Use the factory output directly unless wrapping behavior is necessary and covered by tests. A wrapper must not catch an error around the call, or the prerender of Next.js cannot stop the handler. A metrics route exports GET and HEAD too.

## Matcher of `proxy.ts`

A login redirect or a locale prefix answers the probe instead of the route. Leave the health routes out of the matcher, for example `"/((?!api/health|api/metrics|_next/static|_next/image).*)"`.

## Status policy

Default degraded=200 preserves a reachable but impaired instance. Strict readiness gives 503 when a critical check is degraded and removes the instance from traffic; a failed optional check keeps 200. Choose from orchestration consequences and test exact status values; do not infer status from the body alone.

## Verification matrix

- GET and HEAD execute the correct scope.
- HEAD body is empty.
- summary excludes checks/details/metrics.
- JSON defaults to no details and core redaction.
- default versus strict status mapping is exact.
- metrics content type matches format and HTTP remains 200.
- every success and denial response is no-store, also with a `cache-control` in `headers`.
- invalid cache/protection/CIDR throws at construction.
- `next build` runs no check and lists the route as dynamic.
- valid and invalid credential/proxy cases are covered.

When metrics conversion changes, build `healthcheck-prometheus` before the Next package because the adapter imports its output.
