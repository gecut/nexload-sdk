# Ideation round 3 synthesis (Persian search, image blur, SEO)

Date: 2026-11-28. Brief: [BRIEF-ROUND3.md](./BRIEF-ROUND3.md). Sources: Codex (`gpt-6.2-astra`,
low) and Antigravity (Gemini 4 Hydrogen, xhigh). Claims marked **verified** were checked by the
synthesizer in source or by running code.

## A. Persian search

Decision: build, as companion work of payload-revalidate, in `persian/text` and
`payload-fields`. Full shape is in the payload-revalidate design, section "Companion work in the
same effort: Persian search".

- **Verified**: Payload Postgres `like` splits on `' '` and ANDs `ILIKE '%word%'`
  (`@payloadcms/drizzle/dist/queries/parseParams.js:183-184`); `contains` is one `ILIKE '%value%'`
  (`sanitizeQueryValue.js:203-213`). No escaping, no word cap. Both agents agree.
- **Verified**: `toSearchKey` leaves runs of spaces around a ZWNJ and returns `" "` for a
  ZWNJ-only input (both agents found it; confirmed with Bun from source).
- Agreement: stored normalized column written by a hook, not query-time SQL folding; field in
  `payload-fields`, not `payload-schema`; `pg_trgm` GIN index, backfill and ranking stay in projects.
- Disagreement, joined compounds: Codex keeps `میرود` distinct from `می‌رود`; Antigravity indexes
  both forms. Taken: Antigravity, index side only (`toSearchIndexText`), because users often type
  compounds without the half-space and the cost is a few extra bytes per row.
- Taken from Antigravity: token cap (Payload emits one `ILIKE` per word, unbounded).
- Dropped: `toSqlLikePatterns` (raw SQL callers map `escapeLikePattern` themselves).

## B. Image to CSS gradient placeholder

Decision: do not build, native or pure TS. Both agents agree.

- Time goes to decode, not to the placeholder math. `sharp` (libvips) already decodes natively
  with shrink-on-load. Formatting a 4x3 or 16x12 pixel grid into CSS is well under a millisecond in
  TypeScript. A C addon either re-ships JPEG/PNG/WebP/AVIF decoders (size, CVE surface on
  untrusted uploads) or optimizes the sub-millisecond step.
- A native addon adds a prebuild matrix (darwin-arm64, linux-x64 glibc and musl, linux-arm64),
  Bun N-API checks and `serverExternalPackages` handling in Next.js.
- The real saving (Codex): Payload already runs `sharp` in `create` before `beforeChange`
  (`payload/dist/collections/operations/create.js`); choobinoo then decodes the original again
  through `plaiceholder`. Reusing the smallest generated image size removes a second full decode.
- Output: Next.js `blurDataURL` needs an image data URL, not a gradient. A tiny WebP data URL
  (about 8 lines over `sharp`) serves both `<Image placeholder="blur">` and a zero-JS CSS
  background. Only one runtime consumer (choobinoo) plus one offline script (story-frame).
- Rejected: ThumbHash/BlurHash (client decode or SSR encode step), CSS-only LQIP with CSS math
  functions (cannot feed `blurDataURL`).

## C. SEO modeled on Yoast, Rank Math, AIOSEO, SEOPress

Decision: keep the official Payload plugins and native Next.js routes as the base; add only the
missing pieces, in existing packages first.

| Feature | Home | Reason |
|---|---|---|
| Meta title, description, image, SERP preview | `@payloadcms/plugin-seo` | Already solved; choobinoo uses it |
| Persian admin text of plugin-seo | `payload-preset` | **Verified**: plugin `fa` translation says `کلمه` (words) for character counts (`translations/fa.js:7-15`); preview lacks RTL. The Persian admin preset already owns admin translations |
| Canonical, noindex, nofollow fields | `payload-fields` (`seoExtraFields()` for plugin-seo `fields`) | plugin-seo has no such fields; one indexability decision must drive metadata, sitemap and JSON-LD |
| Safe JSON-LD serialization | new `@nexload-sdk/seo` | Four projects; one embeds raw `JSON.stringify`. Web code must not depend on Payload |
| Sitemap collection (fault isolation, every page, real `lastmod`, noindex filter, percent-encoded Persian slugs) | new `@nexload-sdk/seo/next` | Bugs in nexload-e-commerce (one failing source drops all) and fara-list-landing (`limit: 50`) |
| Metadata mapper (CMS SEO group to Next `Metadata`) | new `@nexload-sdk/seo/next` | Same canonical and robots rule as the sitemap |
| Schema.org types | `schema-dts` (types only) | Existing package; no typed builders of our own |
| Slug-change 301 | project: `@payloadcms/plugin-redirects` + small hook | Plugin exists; wiring is per site (watch) |
| Title templates, robots.txt, hreflang | Next.js `Metadata` and `MetadataRoute` | Native |
| Focus keyword, readability score | dropped | English-centric heuristics fail on Persian morphology and ZWNJ |
| 404 monitor, IndexNow, separate OG/Twitter fields | dropped | Logs cover 404s; IndexNow low value for Google-first sites; overrides are clutter |

Disagreement: Codex extracts only `serializeJsonLd`; Antigravity proposes `seoExtraFields` plus
a web package with schema builders, metadata mapper and sitemap helpers. Taken: Antigravity's
split without the schema builders (`schema-dts` covers types), following the user's direction to
model on WordPress SEO plugins whose core value is one consistent indexability and canonical
decision across meta tags, sitemap and structured data.

Status: idea, not designed. Needs its own design round before planning.
