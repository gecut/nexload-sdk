# healthcheck-next — Optimization

Production choices for @nexload-sdk/healthcheck-next.

**Topic:** optimization
**Package:** `@nexload-sdk/healthcheck-next` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/next/optimization/
## Trust a controlled proxy

IP and CIDR filtering support IPv4 and require trustProxy. Enable it only when the reverse proxy strips and sets the configured header.

## Choose one authorization scheme

Select bearer token or basic authentication per route. Both use the Authorization header.

## Keep responses uncached

Responses use `cache-control: no-store, max-age=0`, and the `headers` option cannot replace it. Health route `includeDetails` defaults to `false`; enable details only for protected routes.

## Export no segment config

The routes run at request time on their own. With `cacheComponents` Next.js refuses `dynamic`, `revalidate`, `fetchCache`, `runtime` and `dynamicParams` in a route file. A manager with the Node adapter needs the Node.js runtime, which is the default.

## Answer before the probe gives up

Set `budgetMs` below the time limit of the probe. Slow optional checks are then reported as timed out and the route still answers.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/healthcheck/next/src/index.ts). · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/healthcheck/nextjs-routes/SKILL.md).
