# Boundaries: types, API, security

### TY-01 · Trust boundary: accept unknown, parse once
### AP-01 · Parse untrusted input once at its origin
### SC-01 · Validate untrusted input at the boundary

Take HTTP, JSON, env and third-party values as `unknown`; parse once at the origin; pass the result down. `as` is not validation.
Bad: `(await req.json()) as Order`. Good: `orderSchema.parse(raw)`.

### TY-02 · Do not hide missing modeling with any, ! or as

Model the missing case; a justified assertion lives in one boundary adapter.
Bad: `items[0]!.id`. Good: `if (!first) return null`.

### TY-03 · Derive types from the canonical source; do not copy them (recommended)

Derive from the schema, const array or generated Payload types.
Bad: a hand-copied union. Good: `(typeof statuses)[number]`.

### TY-04 · Make impossible states unrepresentable (recommended)

Exclusive states form one union.
Bad: `isLoading` plus `error`. Good: one union on `status`.

### TY-05 · Unknown values are null, not zero or an empty string

In updates, `null` clears and a missing key keeps.
Bad: `feeMinor = 0`. Good: `feeMinor: number | null = null`.

### TY-06 · Store raw canonical values; format only at the boundary
### AP-03 · One canonical shape; format only on output

Store one shape: money as integer minor units with currency, IDs as digit strings. Format on output.
Bad: `price = 12.5`. Good: `money(1250005, "IRR")`; E.164 only at the SMS call.

### TY-07 · Time: instants with an explicit timezone, calendars only for display

Require an explicit zone; store UTC ISO. Jalali is for input and display.
Bad: `"2026-12-04 09:30"`. Good: `"2026-12-04T09:30:00+03:30"`.

### AP-02 · Strict parsing with no fail-open

Reject unknown keys; check `res.ok` before parsing.
Bad: `handlers[key]` with `key = "toString"`. Good: `Object.hasOwn(handlers, key)` first.

### AP-04 · Validate before any side effect

Validate on the server before any network, cache or DB work; accept or reject a batch whole.
Bad: revalidate only safe targets. Good: reject all if `targets.some(isUnsafe)`.

### AP-05 · Fixed request check order

Size and type (413, 415), 401, 403, input (400), lookup (404), execute. Authentication is not authorization; a throwing access check fails closed. Count streamed bytes, not `content-length`.
Bad: `await req.json()` before auth. Good: 401, 403, then `readJsonCapped(req, max)`.

### AP-06 · Explicit output contract and declared errors
### SC-05 · Minimal output at the serialize boundary

Encode responses with an allowlisting output schema; undeclared errors become a generic 500.
Bad: `Response.json(user)`. Good: `userOut.parse(user)` first.

### SC-02 · Authorize on the server, deny by default

A hidden button is not authorization.
Bad: `payload.find({ collection })`. Good: add `overrideAccess: false, req`.

### SC-03 · Keep the server/client boundary

Secrets, server callbacks and Node imports stay server-side.
Bad: `clientProps: { apiKey }`. Good: `{ generator: "aiSlug" }`.

### SC-04 · No secrets or PII in logs or metrics

Never log or label credentials, tokens, OTPs, PII, bodies or raw error text; labels stay bounded.
Bad: `{ body, phone }`, a `userId` label. Good: `{ orderId, status }`.

### SC-06 · A missing secret means failure, not an open state (recommended)

Empty secrets fail startup; missing credentials fail closed.
Bad: `if (!ip) return next()`. Good: `if (!ip) return unauthorized()`.

### SC-07 · Prevent injection into HTML, script, CSS and URL

Sanitize HTML; validate URL and CSS values.
Bad: `__html: comment.body`. Good: `sanitizeRichText(html)`.
