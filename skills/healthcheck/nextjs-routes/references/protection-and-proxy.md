# Protection and proxy

## Valid protection

The route factories support bearer, Basic, IPv4 exact addresses, and IPv4 CIDRs. Omit `protect` for an intentionally unprotected minimal probe. `protect: {}` is invalid.

Bearer token and Basic username/password must be configured with nonblank application secrets. White space around the configured token is ignored, so a token from a file may end with a line break. The caller sends `Authorization: Bearer <token>`; the token alone is refused. Bearer and Basic cannot coexist because both use the Authorization header.

IP/CIDR rules require `trustProxy: true`. The default header is `x-forwarded-for`. The address evaluated is the entry at index `entries.length - trustedProxyHops`, counted from the right end, because proxies append to the header and every entry to the left of the trusted ones is client-supplied. `trustedProxyHops` is an integer >= 1 and defaults to `1` (one proxy in front of the app). For `CDN -> nginx -> app` set `trustedProxyHops: 2`. A header with fewer entries than `trustedProxyHops` is denied with 401. A non-integer or `< 1` value throws while the route is built. Configure a different trusted header (`proxyHeader`) only when the reverse proxy contract guarantees it; a single-value header such as `x-real-ip` works only with `trustedProxyHops: 1`.

## Missing token

`next build` evaluates the route file. By default an unset token throws there, which finds the mistake early. When the secrets exist only at runtime, set `onMissingToken: "unavailable"`: without a token each request gets 503 with `HEALTHCHECK_TOKEN_MISSING`, before the address check, and no check runs. The option alone is no protection.

## Fail-closed behavior

Invalid protection or CIDR config throws while the route is built. A range needs one `/` and a prefix from 0 to 32; an octet has no leading zero. At runtime, missing/incorrect credentials, a missing proxy header, or invalid proxy IP return 401 with:

```json
{ "code": "HEALTHCHECK_ROUTE_UNAUTHORIZED", "message": "Unauthorized." }
```

Policy classes compose with AND semantics. Bearer plus allowIps requires both; allowIps plus allowCidrs requires both lists to match.

## Proxy trust

The adapter does not inspect direct socket IP or validate proxy chains. `trustProxy: true` and `trustedProxyHops` are caller assertions. Verify the real number of proxies in each environment (a wrong count either denies everyone or trusts a forgeable entry), and verify that the application cannot be reached through a bypass path.

Current CIDR support is IPv4-only. Reject IPv6 requirements explicitly rather than silently widening access.

A 401 for a bearer or Basic route has a `WWW-Authenticate` header. A route with addresses only has none.

## Caveats

Basic construction permits a whitespace-only password. Validate real secrets strictly.
