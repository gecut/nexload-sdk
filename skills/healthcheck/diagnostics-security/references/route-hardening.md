# Route hardening

## Construction-time validation

For the routes of the core, Next.js and Bun:

- omit `protect` for an intentionally unprotected route; never pass `{}`;
- bearer token must be nonblank, unless `onMissingToken: "unavailable"` turns a missing one into a 503 per request; that option without the key `bearerToken` is refused;
- Basic username must be nonblank and password must be non-empty; reject whitespace-only values in application config;
- bearer and Basic cannot coexist because both use Authorization;
- `allowIps` and `allowCidrs` require `trustProxy: true`;
- only valid IPv4 addresses and IPv4 CIDRs with a prefix of 0 to 32 are accepted; `10.0.0.0` and `10.0.0.0/` are refused as a range;
- only `cache: "no-store"` is valid.

Invalid config must fail route construction, not wait for the first request.

## Runtime denial

Configured policy classes use AND semantics. Bearer plus IP requires both. `allowIps` plus `allowCidrs` also requires membership in both lists.

Missing/incorrect credentials, a missing proxy header, or an invalid proxy IP return 401 with a stable unauthorized body, and with `WWW-Authenticate` when credentials are expected. The default proxy header is `x-forwarded-for`; the address is taken from the right end of the header, by the configured number of trusted hops: `trustedProxyHops` (default `1`) is the number of proxies between the client and the app. Proxies append to the header, so the entries further left come from the client and prove nothing. A header with fewer entries than hops is denied. Direct socket IP is not inspected.

`trustProxy: true` only asserts that the configured header can be trusted. Verify that every proxy appends or overwrites the header, that `trustedProxyHops` matches their number, and that no path bypasses them.

## Cache and headers

Every response, a refused one too, has `cache-control: no-store, max-age=0`; the route sets it last. Custom headers of a health route can still replace the `x-health-*` headers and the content type, so do not set those.

## Known hardening caveats

Basic password validation accepts a whitespace-only password. Reject it in the application configuration. With `onMissingToken: "unavailable"` and no token, the 503 comes before the address check and tells every caller that the token is missing.

Use external private networking or reverse-proxy policy in addition to route protection for diagnostics and metrics. The adapter cannot verify proxy topology.
