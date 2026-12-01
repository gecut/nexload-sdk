---
name: seo
description: "Use when adding or reviewing SEO in a Payload CMS + Next.js App Router project with @nexload-sdk/seo: page metadata, canonical URLs, Open Graph, JSON-LD (Product, Article, Organization, BreadcrumbList), sitemap.ts, robots.ts, AI crawler rules (GPTBot, ClaudeBot, OAI-SearchBot, PerplexityBot), noindex vs robots.txt, Persian or percent-encoded slugs, IRT/IRR prices in schema, a seo-settings admin screen, publishedAt/contentUpdatedAt freshness, or automatic redirects when a slug changes. Also use when a sitemap is empty because one source failed, a title template applies twice, or old URLs 404 after a rename. Do not use for cache revalidation (use payload-revalidate), Persian text normalization (use persian), or logging (use logger)."
---

# SEO

## Purpose

Ship one correct publishing path: Payload stores SEO data, Next.js renders metadata, JSON-LD, sitemap and robots from a portable DTO, and renames become one-hop redirects. Use the package instead of hand-writing any of these pieces.

## The three entries

| Entry | Runtime | Use for |
|---|---|---|
| `@nexload-sdk/seo` | anywhere | `toSeoSite`, `toSeoDocument`, `toRedirectKey`, types `SeoDocument`, `SeoSite`, `SeoRoute`, `SeoSettingsDoc` |
| `@nexload-sdk/seo/next` | Next.js 16 server | `resolveSeo`, `createSitemap`, `createRobots` |
| `@nexload-sdk/seo/payload` | Payload 3.85+ | `nexloadSeo` plugin |

The root and `/next` entries never import `payload`. The web app reads public JSON from the CMS over HTTP and maps it with `toSeoDocument` / `toSeoSite`. Never call `getPayload()` from Next.js for SEO.

## Decision flow

```
CMS (payload.config.ts)
  1. Install @payloadcms/plugin-redirects FIRST, collections: [every SEO collection]
  2. nexloadSeo({ siteUrl, settingsAccess: { update: canManageSeo }, collections: { slug: { path, freshness } }, uploadsCollection, redirects: true, sitemapSources })
  3. Database adapter with transactions (redirect writes are rejected without one)
  4. Import "@nexload-sdk/seo/payload/admin.css" from the admin stylesheet (RTL preview)

Web (Next.js)
  page.tsx      ─► generateMetadata returns resolveSeo(doc, site).metadata; render jsonLd only when non-null
  sitemap.ts    ─► export default createSitemap({ site, sources: { posts: (page) => fetchPage(page) } })
  robots.ts     ─► export default () => createRobots({ site })
  proxy.ts      ─► matcher on CMS routes; live page first, else redirect row via toRedirectKey(path) ─► 308 + Cache-Control: no-store
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| `title: { template }` in a page (doubles with a layout template) | Return `resolveSeo(...).metadata`; it sets `title: { absolute }` once from `seo-settings` |
| `JSON.stringify` into `<script>`; JSON-LD on noindex pages | Use `resolveSeo(...).jsonLd` (escaped; `null` when noindex or canonicalized elsewhere) |
| `price * 10` by hand | Pass `price: { amount, unit: "IRT" }` in the product entity; the Offer uses `convertMoney` to `IRR` and is omitted for invalid prices |
| `Promise.allSettled` + `limit: 5000` in sitemap | `createSitemap` reads every page of each source, isolates a failing source, throws only if all fail |
| `lastModified: updatedAt` | `contentUpdatedAt` (advanced only by configured `freshness` fields on public writes) |
| `encodeURIComponent(slug)` / `decodeURIComponent(param)` | Pass raw or encoded paths; the package encodes each segment once. Look up redirects with `toRedirectKey(pathname)` |
| `Disallow: /lab` to deindex | Set `noIndex` on the documents (or `indexing: false` site-wide); keep them crawlable |
| Listing AI bots by hand | `seo-settings` → Robots → `aiCrawlers`: `search-only` (default), `allow-all`, `block-all-ai` |
| `afterChange` rename hook with `previousDoc` | `redirects: true`; the plugin reads the stored public document, ignores drafts and autosaves, and writes one reference redirect in the same transaction |
| `settingsAccess.update: () => true` or any signed-in user | A real permission check; this screen controls site-wide indexing |

## Data shapes and ownership

- **You own the CMS endpoints.** The package ships no HTTP routes. Expose `/api/seo/route`, `/api/seo/settings` and `/api/seo/sitemap/:source` as Payload `endpoints` (see [Integration](references/integration.md)). Read content with `overrideAccess: false`; the Local API default (`true`) leaks restricted documents.
- **Map on the CMS side.** The endpoint owns the `path` rule, so it calls `toSeoDocument(doc, { path, entity, breadcrumbs })` and returns `SeoDocument` / `SeoRoute`. The web maps only settings, with `toSeoSite(json, { url: SITE_URL })`, after checking `res.ok`.
- **Price:** `{ amount: <safe integer>, unit: "IRT" | "IRR" }`.
- **Images:** absolute URLs, or paths on the site origin. Set Payload `serverURL` to the public CMS origin so upload URLs are absolute.
- **Collections without drafts:** every write is public. Dates and redirects follow each save.
- **`freshness`:** compares stored values of top-level fields (relationship ids, not populated documents).
- **Slugs:** the plugin does not normalize them. Use a unique, required slug field (for Persian, the `persian` / `payload-fields` slug helpers).
- **Route params:** decoding a param for a database `where` is fine. Never encode `path` yourself, and never compare redirect keys without `toRedirectKey`.
- **Static `disallow`:** `createRobots({ site, disallow })` merges with the admin list (union). Neither replaces the other.
- **A section that is not CMS content** (plain Next routes): set `robots: { index: false }` in that layout's `metadata`; do not `Disallow` it.
- **Several collections:** route `/api/seo/route` by URL prefix (one `path` rule per collection, the same functions passed to `nexloadSeo`). Put the endpoints in their own module and import it into `payload.config.ts`.
- **Title field:** `toSeoDocument` reads `title`. For a collection that uses `name`, pass `{ ...doc, title: doc.name }`.
- **`_status` filter:** only on collections with drafts. Collections without drafts have no `_status`.
- **`settingsAccess.read`:** keep it public (the default). The settings endpoint reads anonymously; a restricted read breaks pages, sitemap and robots.
- **One lookup per request:** wrap the web's route fetch in React `cache()` so `generateMetadata` and the page share one call.
- **Renames before installing the plugin:** create redirect rows yourself, with `from: toRedirectKey(oldPath)` and a reference `to`.

## Not supported in v1 (startup error)

Content localization (`config.localization`), `experimental.localizeStatus`, auth collections, an existing `seo-settings` global, and existing top-level `meta`, `publishedAt` or `contentUpdatedAt` fields. Do not work around them; tell the user.

## Known limitations

- Unpublish, then republish at a new path: add the redirect manually.
- Two concurrent renames of the same document can record one redirect.
- Local API `payload.restoreVersion({ draft: true })` in Payload 3.86 publishes.
- One sitemap file; a warning is logged at 45,000 URLs.
- Cache policy belongs to the consumer. If pages, sitemap or robots are cached, revalidate current and old paths on publish, unpublish, rename and settings changes (see `payload-revalidate`).

## Reference routing

- [API contract](references/api-contract.md): signatures, option shapes, defaults, log events.
- [Integration](references/integration.md): copy-paste CMS config, page, sitemap, robots and proxy.

## Verification

After wiring, check the real HTTP output: one `<link rel="canonical">` per page, `jsonLd` absent on noindex pages, `/sitemap.xml` lists only public indexable pages, `/robots.txt` matches the preset, and an old path returns `308` with `Location` and `Cache-Control: no-store`.
