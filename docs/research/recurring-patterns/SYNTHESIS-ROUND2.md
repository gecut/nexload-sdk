# Recurring patterns — round 2 synthesis (need-first discovery)

Date: 2026-11-26. Brief: [BRIEF-ROUND2.md](./BRIEF-ROUND2.md). Sources: Codex (`gpt-6.2-astra`,
low; deep on group A) and Antigravity (Gemini 4 Hydrogen, xhigh; deep on group B, resumed once
after a 5-minute print timeout). Claims marked **verified** were read in source by the
synthesizer. This is discovery, not an approved build list.

## Security finding (act independently of any package)

Credentialed CORS that reflects any origin — **verified**:
- `persianpartshop.ir/apps/api/src/server.ts:41-50` — `origin: (origin) => origin || '*'`, `credentials: true`
- `choobinooo.ir/apps/api/src/rpc/index.ts:33-37` — `origin: (origin) => origin`, `credentials: true`
- `cloud-app/apps/server/src/main.ts:30-33` — `origin: true`, `credentials: true`

Any website can make credentialed requests to these APIs and read the responses if the browser
sends a session cookie. Severity depends on whether auth uses cookies; check each project.

## Candidates (rule of three met)

| # | Working name | Projects | Need | Key verified evidence | Shape |
|---|---|---|---|---|---|
| 1 | **HTTP boundary** (CORS allowlist + public error envelope) | persianpartshop, choobinoo, cloud-app, zarbit, nexload-e-commerce (5) | Cross-origin calls only from allowed origins; errors keep `code`/`field`/`retryAt` without leaking internals | CORS above; zarbit structured envelope vs persianpart message parsing (Antigravity) | `createCorsOriginCheck(origins, { credentials })` throws on empty list; `toPublicError(err, requestId)` |
| 2 | **Destructive DB target guard** | persianpartshop, rasad-srm, nexload-e-commerce, faralist, choobinoo (5) | Seed/reset/backfill never runs against a non-local or production DB | `nexload-e-commerce/apps/cms/src/scripts/reset-db.ts:3-18` runs `DROP SCHEMA public CASCADE` with no env check and a hardcoded fallback URL; persianpart and rasad hand-roll different loopback + DB-name checks | `assertSafeDbTarget(url, { allowedEnvs, dbNamePattern, requireLoopback })` |
| 3 | **Service fetch** (internal HTTP client) | persianpartshop, zarbit, choobinoo, nexload-e-commerce (4) | Internal calls never hang, never retry non-idempotent writes, never follow redirects with credentials | `choobinooo.ir/apps/web/src/shared/lib/payload.ts:17` `init?.signal ?? AbortSignal.timeout(5_000)`: a caller signal disables the timeout; persianpart `sdk.ts` uses `AbortSignal.any` | `createServiceFetch({ baseUrl, timeoutMs, retries, headers })`; `payload-revalidate` sender would reuse it |
| 4 | **Image intake + blur placeholder** | persianpartshop, choobinoo, nexload-e-commerce, faralist, story-frame (5) | Uploads are real raster images within pixel limits; previews are generated one way | persianpart API checks only the extension and allows `.svg`, while its MCP path decodes bytes with `sharp` and caps 40 MP; choobinoo accepts `image/*` incl. SVG (Antigravity) | `inspectRasterImage(bytes, limits)` + `renderBlurCss(bytes)`; Payload hook wrapper |
| 5 | **Client IP + rate limiter** | nexload-e-commerce, zarbit, persianpartshop, mechatron (4) | Limits cannot be bypassed by spoofed headers and survive multiple instances | `nexload-e-commerce/apps/api/src/middleware/rate-limit.ts`: unbounded `Map`, trusts `cf-connecting-ip` / `x-real-ip` / `x-forwarded-for` from any caller | `resolveClientIp(req, { trustedProxies })` + `createRateLimiter({ store })`; merge with planned OTP (#3) |
| 6 | **Persian SQL search** | persianpartshop, zarbit, choobinoo, nexload-e-commerce (4) | Persian/Arabic letters, digits and ZWNJ match; `%`, `_`, `\` are escaped | persianpart: one endpoint folds letters + escapes, a sibling only escapes; choobinoo/nexload pass raw strings to `like`/`contains` (Antigravity) | Extend `@nexload-sdk/persian` with a `/sql` subpath: `escapeLikePattern`, `toSearchLikePattern` |
| 7 | **Sitemap collector** | choobinoo, nexload-e-commerce, fara-list-landing (+faralist-landing), mechatron (4 families) | Every eligible page listed with real modification dates | **verified** `fara-list-landing` blog sitemap reads one page (`limit: 50`) and sets `lastmod = new Date()` for every post; nexload drops all dynamic entries when one source fails | `collectSitemap({ origin, paths, sources })` returning Next.js `MetadataRoute.Sitemap` |
| 8 | **Page contract** (pagination) | nexload-e-commerce, cloud-app, faralist (3) | Valid page input with server-enforced max, and metadata clients can trust | **verified** faralist `paginationInputSchema` uses `z.number()` (query string `"2"` fails), `total: z.number()` accepts negatives | `pageContract({ defaultSize, maxSize, coerce })` (Zod) |
| 9 | **Browser draft recovery** | choobinoo, calc.gecut, persianpartshop (3) | Unfinished form work survives reload; user sees when a save failed | **verified** choobinoo removes the previous draft when `setItem` throws (`use-custom-order.ts:552`) | `openDraft({ key, version, decode })` with explicit outcomes |

Disagreement: Antigravity rejected sitemaps as "thin per-site config"; Codex found traversal and
`lastmod` bugs. Kept as a candidate because the bugs are correctness, not configuration.

## Watch (2 projects)

- **Post-commit side effects** (`runAfterCommit(req, key, fn)`, `getTransactionDb(req)`):
  persianpartshop `lib/committed-sms.ts` exists but `_notify-order.after-change.ts` still enqueues
  SMS inside `afterChange`; nexload-e-commerce reads `req.transactionID` without awaiting it. Note:
  `payload-revalidate` needs the same mechanism internally, and the planned SMS queue and outbox
  will too. Exposing it once in `payload-hooks` would give three in-repo consumers.
- **Safe JSON-LD** (`<JsonLd data />` escaping `<`): choobinoo escapes; fara-list-landing uses plain
  `JSON.stringify`.
- **FK RESTRICT guard + `23503` to 409**: persianpartshop, nexload-e-commerce.

## Rejected

Env loader (deprecated in favor of `@t3-oss/env-core`) · nginx/cdn Dockerfile (already a shared
image) · static content validators (per-site schemas) · spreadsheet importer (different row
policies) · generic Telegram cooldown (different need) · SQLite sync/backup (single project) ·
`toSearchKey` in faralist-catalog (adoption gap: the SDK already exports it).

## Coverage gaps

`persianpart-video` was not readable by Antigravity (no manifests, no listing tool without shell).
Codex skimmed it without findings. Runtime and deployment were not verified.
