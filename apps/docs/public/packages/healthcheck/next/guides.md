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

export const dynamic = "force-dynamic";

export const { GET } = createNextHealthRoute(health, {
  scope: "liveness",
});
```

```ts
// app/api/health/ready/route.ts
import { health } from "@/lib/health";
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";

export const dynamic = "force-dynamic";

export const { GET } = createNextHealthRoute(health, {
  scope: "readiness",
});
```

***

## Protecting Diagnostics Endpoints

Detailed diagnostic reports must not be public. Pass `protect` with a bearer token, basic auth, or an IP allowlist:

```ts
// app/api/health/diagnostics/route.ts
import { health } from "@/lib/health";
import { createNextHealthRoute } from "@nexload-sdk/healthcheck-next";

const token = process.env.HEALTH_DIAGNOSTICS_TOKEN;
if (!token) throw new Error("HEALTH_DIAGNOSTICS_TOKEN is required");

export const dynamic = "force-dynamic";

export const { GET, HEAD } = createNextHealthRoute(health, {
  scope: "diagnostics",
  includeDetails: true,
  protect: { bearerToken: token },
});
```

The caller sends `Authorization: Bearer <token>`. A failed check answers `401`. The route throws `HEALTHCHECK_INVALID_CONFIG` at construction when `protect` is empty, when the token is blank, or when `bearerToken` and `basicAuth` are both set.

### IP Allowlists Behind Proxies

`allowIps` and `allowCidrs` are IPv4 only and require `trustProxy: true`. The client address is read from the right end of the proxy header, because the entries to the left can be forged by the client. `trustedProxyHops` (integer >= 1, default `1`) is the number of proxies you run in front of the app:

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

### 1. Next.js Static Compilation Stale Responses

If Next.js renders the route at build time, export `dynamic` from the route file. The response headers of `createNextHealthRoute` do not change how Next.js renders the route:

```ts
export const dynamic = "force-dynamic";
```

### 2. Edge Runtime Incompatibility with Node Checks

If your Next.js route uses `export const runtime = 'edge'`, do not include Node-specific checks (like `containerResourceCheck` or `dnsCheck`) in your health manager. Use edge-safe core checks or run the health route on the standard Node runtime.
