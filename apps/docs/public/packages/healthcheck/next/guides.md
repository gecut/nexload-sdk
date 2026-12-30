# Production Guides & Recipes

Setting up liveness, readiness, and protected diagnostics routes in Next.js App Router.

**Topic:** guides
**Package:** `@nexload-sdk/healthcheck-next` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/healthcheck/next/guides/
## Dual Route Pattern (Liveness & Readiness)

In Kubernetes and container platforms, configure two separate route handlers:

```ts
// app/api/health/live/route.ts
import { health } from "@/lib/health";
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "liveness",
});
```

```ts
// app/api/health/ready/route.ts
import { health } from "@/lib/health";
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "readiness",
  budgetMs: 800, // below the time limit of the probe
});
```

The files export the handlers and nothing else. At the end of `budgetMs` the checks that are still pending are reported as `CHECK_TIMEOUT`, so the route answers before the probe gives up.

With `STRICT_READINESS_HTTP_STATUS_POLICY` as `httpStatus`, a critical check that is `degraded` gives 503. A failed optional check keeps 200.

***

## Keep Health Routes out of `proxy.ts`

A login redirect or a locale prefix in `proxy.ts` answers the probe instead of the route. Exclude the health routes from its matcher:

```ts
// proxy.ts
export const config = {
  matcher: ["/((?!api/health|api/metrics|_next/static|_next/image).*)"],
};
```

***

## Protecting Diagnostics Endpoints

Detailed diagnostic reports must not be public. Pass `protect` with a bearer token, basic auth, or an IP allowlist:

```ts
// app/api/health/diagnostics/route.ts
import { health } from "@/lib/health";
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "diagnostics",
  includeDetails: true,
  protect: { bearerToken: process.env.HEALTH_DIAGNOSTICS_TOKEN },
});
```

The caller sends `Authorization: Bearer <token>`; a token without the scheme is refused. A refused request gets `401` with a `WWW-Authenticate` header. The route throws `HEALTHCHECK_INVALID_CONFIG` when it is created and `protect` is empty, the token is unset or blank, or `bearerToken` and `basicAuth` are both set.

### Builds Without the Secrets

`next build` evaluates the route file, so an unset token stops the build. When the secrets exist only at runtime, let the route answer `503` until it has a token:

```ts
export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "diagnostics",
  protect: {
    bearerToken: process.env.HEALTH_DIAGNOSTICS_TOKEN,
    onMissingToken: "unavailable", // 503 with HEALTHCHECK_TOKEN_MISSING, no check runs
  },
});
```

### IP Allowlists Behind Proxies

`allowIps` and `allowCidrs` are IPv4 only and require `trustProxy: true`. A range needs its prefix, such as `10.0.0.0/8`; a malformed one throws. The client address is read from the right end of the proxy header, because the entries to the left can be forged by the client. `trustedProxyHops` (integer >= 1, default `1`) is the number of proxies you run in front of the app:

```ts
export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "diagnostics",
  protect: {
    trustProxy: true,
    trustedProxyHops: 2, // CDN -> nginx -> app
    allowCidrs: ["10.0.0.0/8"],
  },
});
```

If the header has fewer entries than `trustedProxyHops`, the request is denied. Use `proxyHeader` to read a header other than `x-forwarded-for`.

***

## Troubleshooting & Common Pitfalls

### 1. `Route segment config "dynamic" is not compatible with nextConfig.cacheComponents`

With `cacheComponents: true`, Next.js 16 refuses `dynamic`, `revalidate`, `fetchCache`, `runtime` and `dynamicParams` in a route file. Remove them. The routes read the request before they run a check, so Next.js serves them at request time anyway. An app without `cacheComponents` may keep `export const runtime = "nodejs"`, which is the default.

### 2. Edge Runtime Incompatibility with Node Checks

`@nexload-sdk/healthcheck-node` does not run on the Edge runtime. A route with `runtime = "edge"` needs a manager with core checks only.
