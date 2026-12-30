---
"@nexload-sdk/healthcheck": major
"@nexload-sdk/healthcheck-bun": major
"@nexload-sdk/healthcheck-next": major
---

Serve health and metrics routes from the core on any framework, at request time.

The new entry `@nexload-sdk/healthcheck/http` has `createHealthRoute` and `createMetricsRoute`. Both return `{ GET, HEAD }`, from `Request` to `Response`. `healthcheck-bun` re-exports them for `Bun.serve({ routes })`, and `createNextHealthRoute` is `createHealthRoute`.

Next.js: a route reads the request before it runs a check, so `next build` runs no check and stores no answer. It needs no segment config, and with `cacheComponents` Next.js 16 refuses it. Before:

```ts
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export const { GET, HEAD } = createNextHealthRoute(health, { scope: "readiness" });
```

After:

```ts
export const { GET, HEAD } = createNextHealthRoute(health, { scope: "readiness" });
```

| `healthcheck-next` | Before | After |
| --- | --- | --- |
| `bearerToken` | `Authorization: <token>` was accepted too | only `Authorization: Bearer <token>` |
| `allowCidrs` with a malformed range, such as `10.0.0.0/` | accepted | throws `HEALTHCHECK_INVALID_CONFIG` when the route is created |
| `headers` with `cache-control` | replaced the header | the header stays `no-store, max-age=0` |
| Strict policy and a failed optional check | 503 | 200 |
| `createNextMetricsRoute` | `{ GET }` | `{ GET, HEAD }` |
| A 401 answer for a token or a login | no challenge | has `WWW-Authenticate` |

What to do:

- Send the token with the scheme `Bearer`, also from the scraper and the uptime monitor.
- Write a range with one `/` and a prefix from 0 to 32.
- Remove the segment exports from the health routes.

New options: `budgetMs` ends the run before the probe gives up. `protect.onMissingToken: "unavailable"` answers 503 with `HEALTHCHECK_TOKEN_MISSING` while no token is set, for a build without the secrets of the runtime; by default an unset token still throws. White space around a configured token is ignored. Basic authentication accepts logins in any script, and a service name outside ASCII no longer breaks the answer.
