# Brief: SEO, GEO and AEO feature design for nexload-sdk

Read-only. Do not edit, create or delete any file. Do not run shell commands, builds, installs
or network calls. Never copy secret values.

## Mindset (`superpowers:brainstorming`, apply it)

Understand the why first. Evidence before ideas. Drop weak features. Prefer the simplest shape
that fixes the need. YAGNI: no speculative options or extension points. Every proposal carries
its reason. Do not ask questions; decide and justify. Disagree with the inputs below when the
evidence says so.

## Inputs (read all of them)

1. User research, stack synthesis (Persian): `nexload-sdk/docs/research/2026-11-28-seo-stack-synthesis.md`.
   Key proposals: Payload owns data, Next owns the response, a worker owns analysis; option A
   (derive SEO output at render time from CMS data) plus limited option C (audit live HTML);
   possible names `@nexload-sdk/payload-seo` (CMS) and `@nexload-sdk/seo/next` (web); preset only
   wires; Next never initializes Payload, it reads a public DTO over HTTP; delivery phases 1-4.
2. User research, WordPress plugin capability matrix: `nexload-sdk/docs/research/2026-11-28-wordpress-seo-capabilities.md`.
   Borrow TSF sane defaults, Yoast editor UX, Rank Math redirect/404 workflow, AIOSEO bulk
   edits/revisions, SEOPress composable developer surface.
3. GEO/AEO research: `nexload-sdk/docs/research/2026-11-28-geo-aeo-research.md`.
4. Round-3 synthesis (section C): `nexload-sdk/docs/research/recurring-patterns/SYNTHESIS-ROUND3.md`.
   Verified there: `@payloadcms/plugin-seo` 3.85 gives meta title/description/image, SERP preview
   and overview, extensible `fields`; its Persian translation calls characters `کلمه` (words);
   preview has no RTL. Bugs in projects: nexload-e-commerce sitemap drops all dynamic entries when
   one source fails (`nexload-e-commerce/apps/web/src/app/sitemap.ts:22`); fara-list-landing blog
   reads `limit: 50` (`fara-list-landing/src/lib/payload/blogs.ts:67`); faralist-landing embeds raw
   `JSON.stringify` in JSON-LD (`faralist-landing/app/layout.tsx:134`); choobinoo escapes it
   (`choobinooo.ir/apps/web/src/shared/lib/structured-data.ts:319`).
5. Planned `payload-revalidate` design: `nexload-sdk/docs/superpowers/specs/2026-11-26-payload-revalidate-design.md`
   (post-commit per-transaction batching, `oldSlug`, tags and paths).
6. Existing packages to place features in: `nexload-sdk/packages/payload-fields/README.md`,
   `nexload-sdk/packages/payload-schema/README.md`, `nexload-sdk/packages/payload-preset/README.md`,
   `nexload-sdk/packages/persian/src/text/index.ts`, `nexload-sdk/docs/architecture/PROJECT-KNOWLEDGE-BASE.md`.

## Project goal

`nexload-sdk` extracts reusable, minimal, safe-by-default primitives for the Nexload modular
monolith: `apps/web` Next.js 16 App Router with Cache Components, `apps/api` Bun + oRPC, `apps/cms`
Payload CMS 3 + PostgreSQL. Iranian shops and content sites, Persian (RTL) first, Jalali display,
money stored as integer `IRT` or `IRR`. Logging through `@nexload-sdk/logger`. Build only what an
existing package or platform feature does not already solve.

## What to decide

1. **Package split and names.** One CMS package or features spread into `payload-fields` /
   `payload-preset`? One web package with subpaths? Where does the shared SEO DTO type live so
   `apps/web` never imports `payload`?
2. **CMS side.** Fields beyond plugin-seo (canonical, robots, snippet controls `nosnippet`
   `max-snippet` `max-image-preview`, OG override or not), `seo-settings` global (business entity,
   title template, social defaults, AI crawler policy, IndexNow key env name), Persian translation
   fix, slug-change redirect via `@payloadcms/plugin-redirects` (loop/chain prevention),
   IndexNow ping after commit, freshness timestamp (substantive change vs any save).
3. **Web side.** Resolver from DTO to Next `Metadata` (one canonical, one robots decision),
   JSON-LD graph (`@id` linking, Organization/WebSite/Person/Article/Product/ProductGroup/
   BreadcrumbList; `schema-dts` types or own), safe serialization, sitemap collector (fault
   isolation, pagination, `generateSitemaps` index, image entries, percent-encoded Unicode
   slugs, real `lastmod`, noindex/redirect/draft exclusion), robots.ts with AI crawler presets,
   redirect execution in Next (middleware/proxy vs route), price in schema (ISO 4217 `IRR`,
   explicit conversion from `IRT`).
4. **GEO/AEO.** Which of the GEO/AEO "take" list belongs in v1, which later, which nowhere.
5. **Editorial checks.** Which explainable checks (missing meta, duplicate title, canonical to a
   redirect, schema price mismatch, AEO structure checks, image alt) and where they run
   (admin field component, `beforeChange` warning, worker job). No single score.
6. **Phasing.** v1 scope that fixes the verified bugs and gives a correct publishing path; what
   moves to v2+ (analysis worker, crawler audit, Search Console/Bing sync, AI suggestions,
   internal links, 404 monitor, product feeds).
7. **Integration** with `payload-revalidate` (which tags/paths SEO changes must invalidate: sitemap,
   robots, global changes) and with `persian` (normalization for duplicate-title checks).

## Output contract (enforced)

Markdown, no preamble, under 3000 words. A section missing a field is invalid.

```
## 1. Package split
- Packages and subpaths: <name — runtime — depends on — owns>
- Why not in existing packages: <reason per feature moved out>
- DTO: <type name, where it lives, shape sketch (TS, at most 20 lines)>

## 2. CMS features (v1)
Table: feature | API (signature) | source of truth | reason | risk

## 3. Web features (v1)
Table: feature | API (signature) | reason | risk
Usage sketch: page.tsx generateMetadata + JSON-LD + sitemap.ts + robots.ts (TS, at most 30 lines)

## 4. GEO / AEO
Table: feature | v1 | later | never | reason (cite first-party source where one exists)

## 5. Editorial checks
Table: check | runs where | v1/later | why it is explainable

## 6. Phases
v1 / v2 / v3 with acceptance evidence for each

## 7. Integration
revalidate tags/paths, redirects plugin, persian, logger

## 8. Disagreements with the inputs
Each: input claim | your position | evidence

## Rejected
One line each.
```
