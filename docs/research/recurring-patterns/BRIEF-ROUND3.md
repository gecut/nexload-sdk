# Brief: ideation round 3 (Persian search, image blur, SEO)

Read-only. Do not edit, create or delete any file. Do not run shell commands, builds, installs
or network calls. Never copy secret values into your answer (env var names are fine).

## Mindset (`superpowers:brainstorming`, apply it)

Understand the why before the how. Evidence before ideas. Drop weak ideas. Prefer the simplest
shape that fixes the need. YAGNI: no speculative options or extension points. Every proposal
carries its reason. Do not ask questions; decide and justify. Disagree with the user's proposal
when the evidence says so, and say why.

## Project goal

`nexload-sdk` (`~/Codes/nexload-sdk`) extracts reusable, minimal, safe-by-default primitives that
were duplicated across apps of the Nexload modular monolith: `apps/web` Next.js 16 App Router
with Cache Components, `apps/api` Bun + oRPC, `apps/cms` Payload CMS 3 + PostgreSQL. Packages are
independently installable. Logging goes through `@nexload-sdk/logger`. A package is built only
when no existing package or platform feature already solves the need (user rule from round 2).

Existing packages: `logger`, `healthcheck` suite, `payload-schema` (define fields once, compile
to Payload fields + Zod 4; `defineEntity`, `field.*`, `payloadFields(entity)`), `payload-fields`
(Unicode slug, Jalali date, Toman money, Iranian identity/contact/bank/address field factories,
Admin UI components under `./admin/*`), `payload-operations`, `payload-editor`, `payload-hooks`,
`payload-preset` (Persian admin, RTL, Tehran timezone), `persian` (subpaths `./text`, `./digits`,
`./date`, `./mobile`, `./money`, `./identity`, `./bank`, `./geo`, `./relative`, `./zod`).
Planned: `payload-revalidate` (design: `nexload-sdk/docs/superpowers/specs/2026-11-26-payload-revalidate-design.md`;
it handles `oldSlug` and per-transaction batching).

## Topic A — complete the Persian SQL search idea

User decision: build it, inside `@nexload-sdk/persian` (and an existing Payload package if a field
is needed), as part of the payload-revalidate implementation effort. Your job: what must the
complete version contain so search is correct end to end?

Verified evidence:
- `nexload-sdk/packages/persian/src/text/index.ts:30-50` — `normalizePersianText` (NFKC, ي/ى→ی,
  ك/ڪ→ک, strips bidi/zero-width chars, collapses spaces/ZWNJ, digit mode) and `toSearchKey`
  (removes diacritics, Latin digits, ZWNJ→space, lowercase).
- `persianpartshop.ir/apps/cms/src/modules/catalog/catalog-query-sql.ts:19` — one SQL path folds
  letters and escapes `%`, `_`, `\`; a sibling path only escapes.
- `choobinooo.ir/apps/api/src/rpc/services/catalog.service.ts:131` and
  `nexload-e-commerce/apps/cms/src/modules/catalog/catalog.operations.ts:313` — raw user strings
  into Payload `like`/`contains`.
- `faralist-catalog/src/features/catalog/catalog-filters.ts:9` — client-side normalization only.

Questions to settle: query-side vs stored-side normalization (a normalized search column written
by a hook, plus backfill), how Payload's `like` and `contains` operators build SQL on Postgres
(read the adapter source under `node_modules/@payloadcms/drizzle` in any project if you can;
say if you could not), LIKE escaping with `ESCAPE`, `pg_trgm` index, Arabic Yeh/Kaf and
Persian/Arabic-Indic digits in both data and query, ZWNJ and half-space word boundaries,
ranking. Name what belongs in `persian/text`, what (if anything) in `payload-fields` or
`payload-schema`, and what stays project-specific.

## Topic B — image to CSS gradient placeholder, high-performance native

User proposal: a package that turns an image into a CSS gradient placeholder, built for extreme
performance, even a C library loaded into Node through a native addon. User thinks it is
valuable. Evaluate honestly.

Evidence of current copies:
- `persianpartshop.ir/apps/cms/src/mcp/transfers.ts:122` — `sharp` decode, 40 MP cap.
- `faralist.com/packages/media/src/processing.ts:17` — `sharp` processing.
- `choobinooo.ir/packages/core/src/collections/content/media/hooks/before-change.ts` — Payload
  upload + `plaiceholder` (archived upstream, maintenance mode).
- `story-frame/scripts/generate-blur.mjs:31` — shells out to `cwebp`.
- Payload 3.85 runs upload processing in `create` before `beforeChange`.

Consider: where the time actually goes (decode of the full image vs averaging a few pixels),
libvips shrink-on-load in `sharp`, cost of shipping a native addon (prebuilt binaries per
platform: darwin-arm64, linux-x64 glibc/musl, linux-arm64; Bun N-API compatibility; Next.js and
Payload bundling), alternatives (pure TS over `sharp` raw output, WASM, Rust `napi-rs`,
ThumbHash, BlurHash, CSS-only LQIP that encodes the image in CSS custom properties). What output
format is best for Next.js `placeholder`/`blurDataURL` and for zero client JS? Give a clear
verdict: build native, build pure-TS, or do not build.

## Topic C — SEO modeled on the best WordPress SEO plugins

User direction: use the best WordPress SEO plugins (Yoast SEO, Rank Math, All in One SEO, SEOPress)
as the model. Put features into existing packages (`payload-schema`, `payload-fields`, others)
where they fit; propose a new package only for what does not fit.

Verified evidence:
- `choobinooo.ir/packages/core/package.json` depends on `@payloadcms/plugin-seo`.
- `choobinooo.ir/apps/web/src/shared/lib/structured-data.ts:319` — JSON-LD with `<` escaping.
- `faralist-landing/app/layout.tsx:134` — raw `JSON.stringify` in JSON-LD script.
- `_gh-mirror/gecut_gecut.ir/src/components/seo/json-ld.tsx:10`,
  `_gh-mirror/gecut_farsrail.com/src/components/structured-data.tsx:227` — escaped JSON-LD.
- `nexload-e-commerce/apps/web/src/app/sitemap.ts:22` — batched sources; one failing source drops
  all dynamic entries.
- `fara-list-landing/src/lib/payload/blogs.ts:67` — blog sitemap reads one page (`limit: 50`) and
  sets `lastmod = new Date()` for every post.
- `_gh-mirror/gecut_pilotstudio.org/next-sitemap.config.js` — `next-sitemap`.

Features to weigh (take or drop each with a reason): per-document SEO fields (title, meta
description, canonical, robots noindex/nofollow, OG/Twitter overrides, focus keyword), title
templates and separators, SERP/social preview in admin, content analysis and readability
(does it work for Persian?), schema.org per type (Organization, WebSite, Article, Product,
BreadcrumbList, FAQ, LocalBusiness) with a graph and `@id` links, XML sitemap index per type with
real `lastmod`, noindex exclusion and image entries, redirects manager (301 on slug change,
`oldSlug`), 404 monitor, breadcrumbs, robots.txt, IndexNow ping, hreflang. Compare with what
Payload's official `@payloadcms/plugin-seo` and `@payloadcms/plugin-redirects` and Next.js
`generateMetadata`, `MetadataRoute.Sitemap`, `MetadataRoute.Robots` already give. Persian/RTL
specifics matter (Jalali dates never go in `lastmod`; Unicode slugs must be percent-encoded in
sitemap URLs).

## Output contract (enforced)

Markdown, no preamble, under 2500 words. Any item missing a field is invalid: drop it.

```
## A. Persian search
### Need and silent mistakes (cite file:line)
### Complete shape
- persian/text: <exports with signatures>
- Payload package (if any): <field/hook with signature, which package, why there>
- Stays in projects: <list>
### Usage sketch (TypeScript, at most 15 lines)
### Cost / risk
### Verdict

## B. Image blur placeholder
### Where time goes (with numbers or reasoning)
### Options compared (native C, napi-rs, WASM, pure TS over sharp, ThumbHash/BlurHash, CSS-only LQIP)
### Recommended shape + usage sketch (at most 10 lines)
### Cost / risk
### Verdict: build native | build pure-TS | do not build — reason

## C. SEO
### Feature table: feature | WordPress plugin that has it | already solved by (Payload plugin / Next) | home (payload-schema | payload-fields | new package | project) | take/drop + reason
### New package (only if needed): name, scope, why existing packages cannot hold it
### Usage sketch (at most 15 lines)
### Cost / risk
### Verdict
```

Then `## Rejected` (one line each) and `## Coverage` (what you read, what you could not read and why).
