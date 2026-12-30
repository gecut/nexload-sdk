---
name: seo
description: "Use when adding or reviewing SEO in Payload CMS + Next.js App Router with @nexload-sdk/seo: metadata, canonical URLs, Open Graph, JSON-LD, sitemap.ts, robots.ts and AI crawler rules, Persian slugs, IRT/IRR prices, the seo-settings global, freshness dates, slug-change redirects, an empty sitemap or a doubled title template."
metadata:
  package: "@nexload-sdk/seo"
  audience: consumer
---

# SEO

## Purpose

Ship one correct publishing path: Payload stores SEO data, Next.js renders metadata, JSON-LD, sitemap and robots from a portable DTO, and renames become one-hop redirects. Use the package instead of hand-writing any of these pieces.

## The three entries

| Entry | Runtime | Use for |
|---|---|---|
| `@nexload-sdk/seo` | anywhere | `toSeoSite`, `toSeoDocument`, `toRedirectKey`, types `SeoDocument`, `SeoSite`, `SeoRoute`, `SeoSettingsDoc` |
| `@nexload-sdk/seo/next` | Next.js 16 server | `resolveMetadata`, `resolveJsonLd`, `resolveSeo` (both), `createSitemap`, `createRobots` |
| `@nexload-sdk/seo/payload` | Payload 3.95+ | `nexloadSeo` plugin |

The root and `/next` entries never import `payload`. The web app reads public JSON from the CMS over HTTP and maps it with `toSeoDocument` / `toSeoSite`. Never call `getPayload()` from Next.js for SEO.

## Decision flow

```
CMS (payload.config.ts)
  1. Install @payloadcms/plugin-redirects FIRST, collections: [every SEO collection]
  2. nexloadSeo({ siteUrl, settingsAccess: { update: canManageSeo }, collections: { slug: { path, freshness } }, uploadsCollection, redirects: true, sitemapSources })
  3. Database adapter with transactions (redirect writes are rejected without one)
  4. Import "@nexload-sdk/seo/payload/admin.css" from the admin stylesheet (RTL preview)

Web (Next.js), each route at request time with `await connection()`; no file exports `dynamic`
  lib/seo.ts    ─► cached CMS reads ("use cache" + cacheTag); throw when !res.ok; read SITE_URL outside "use cache"
  page.tsx      ─► generateMetadata returns resolveMetadata(doc, site); render resolveJsonLd(doc, site) only when non-null
  sitemap.ts    ─► await connection(); return createSitemap({ site, sources: { posts: (page) => getSitemapPage("posts", page) } })()
  robots.ts     ─► await connection(); return createRobots({ site })
  proxy.ts      ─► matcher on CMS routes; live page first, else redirect row via toRedirectKey(path) ─► 308 + Cache-Control: no-store; missing ─► 404

Upgrade from version 1 ─► references/migration-v1-v2.md
Plugin added to existing documents ─► run the publishedAt script in references/integration.md, section 3
```

## Rules that fix the usual mistakes

| Mistake | Do this instead |
|---|---|
| `title: { template }` in a page (doubles with a layout template) | Return `resolveMetadata(...)`; it sets `title: { absolute }` once from `seo-settings` |
| `JSON.stringify` into `<script>`; JSON-LD on noindex pages | Use `resolveJsonLd(...)` (escaped; `null` when noindex or canonicalized elsewhere) |
| `price * 10` by hand | Pass `price: { amount, unit: "IRT" }` in the product entity; the Offer uses `convertMoney` to `IRR` and is omitted for invalid prices |
| `Promise.allSettled` + `limit: 5000` in sitemap | `createSitemap` reads every page of each source. A failed source fails the sitemap, so that Next.js never stores a partial one |
| `onSourceError: "skip"` in a cached or prerendered sitemap | Keep the default `"throw"`. `"skip"` fits only a sitemap that is made for each request |
| `export const dynamic = "force-dynamic"` | `await connection()` from `next/server`. `next build` refuses `dynamic` with `cacheComponents: true` |
| `SITE_URL` read at module level or in a prerendered route (the output keeps the URL of the build) | Read it in a function, after `await connection()` |
| `meta.title` as the product name; brand or GTIN added to the JSON-LD string by hand | `Product.name` is `title`; pass `brand`, `gtin`, `mpn`, `color`, `material`, `size`, `additionalProperty`, `aggregateRating` in the entity |
| `openGraph.locale` added to the metadata by hand | `toSeoSite(settings, { url, locale: "fa_IR" })` |
| `lastModified: updatedAt` | `contentUpdatedAt` (advanced only by configured `freshness` fields on public writes) |
| `encodeURIComponent(slug)` / `decodeURIComponent(param)` | Pass raw or encoded paths; the package encodes each segment once. Look up redirects with `toRedirectKey(pathname)` |
| `Disallow: /lab` to deindex | Set `noIndex` on the documents (or `indexing: false` site-wide); keep them crawlable |
| Listing AI bots by hand | `seo-settings` → Robots → `aiCrawlers`: `search-only` (default), `allow-all`, `block-all-ai` |
| `afterChange` rename hook with `previousDoc` | `redirects: true`; the plugin reads the stored public document, ignores drafts and autosaves, and writes one reference redirect in the same transaction. It replaces a redirect of its own when a new page reused the path, and keeps one that a person wrote |
| `settingsAccess.update: () => true` or any signed-in user | A real permission check; this screen controls site-wide indexing |

## Data shapes and ownership

- **You own the CMS endpoints.** The package ships no HTTP routes. Expose `/api/seo/route`, `/api/seo/settings` and `/api/seo/sitemap/:source` as Payload `endpoints` (see [Integration](references/integration.md)). Read content with `overrideAccess: false`; the Local API default (`true`) leaks restricted documents.
- **Map on the CMS side.** The endpoint owns the `path` rule, so it calls `toSeoDocument(doc, { path, entity, breadcrumbs })` and returns `SeoDocument` / `SeoRoute`. The web maps only settings, with `toSeoSite(json, { url: SITE_URL })`, after checking `res.ok`.
- **Price:** `{ amount: <safe integer>, unit: "IRT" | "IRR" }`.
- **Images:** absolute URLs, or paths on the site origin. Set Payload `serverURL` to the public CMS origin so upload URLs are absolute.
- **Collections without drafts:** every write is public. Dates and redirects follow each save.
- **`freshness`:** compares stored values of top-level fields (relationship ids, not populated documents). Payload does not start if a name does not exist or is a `join` or `virtual` field.
- **Imports:** a Local API call with `overrideAccess: true` can give `publishedAt`. A stored date is never replaced.
- **Slugs:** the plugin does not normalize them. Use a unique, required slug field (for Persian, the `persian` / `payload-fields` slug helpers).
- **Route params:** decoding a param for a database `where` is fine. Never encode `path` yourself, and never compare redirect keys without `toRedirectKey`.
- **Static `disallow`:** `createRobots({ site, disallow })` merges with the admin list (union). Neither replaces the other. A custom rule for `*` goes into every group that no preset blocks.
- **A section that is not CMS content** (plain Next routes): set `robots: { index: false }` in that layout's `metadata`; do not `Disallow` it.
- **Several collections:** route `/api/seo/route` by URL prefix (one `path` rule per collection, the same functions passed to `nexloadSeo`). Put the endpoints in their own module and import it into `payload.config.ts`.
- **Title field:** `toSeoDocument` reads `title`. For a collection that uses `name`, pass `{ ...doc, title: doc.name }`.
- **`_status` filter:** only on collections with drafts. Collections without drafts have no `_status`.
- **`settingsAccess.read`:** keep it public (the default). The settings endpoint reads anonymously; a restricted read breaks pages, sitemap and robots.
- **One lookup per request:** `generateMetadata` and the page share the `"use cache"` entry. Without `cacheComponents`, wrap the reads in React `cache()`.
- **Renames before installing the plugin:** create redirect rows yourself, with `from: toRedirectKey(oldPath)` and a reference `to`. A `from` in another spelling is stored as that key.
- **Custom redirects:** the CMS endpoint must also answer rows with `to.type === "custom"`.
- **SQL:** `redirects: true` adds the column `seo_automatic` to `redirects`. Create and run a migration before the new CMS starts.

## Not supported (startup error)

Content localization (`config.localization`), `experimental.localizeStatus`, auth collections, an existing `seo-settings` global, existing top-level `meta`, `publishedAt` or `contentUpdatedAt` fields, an existing `seoAutomatic` field in `redirects`, and unknown `freshness` names. Do not work around them; tell the user.

## Known limitations

- Unpublish, then republish at a new path: add the redirect manually.
- Two concurrent renames of the same document can record one redirect.
- Local API `payload.restoreVersion({ draft: true })` in Payload 3.97 publishes.
- `createSitemap` does not split; a warning is logged at 45,000 URLs. For more, write several sitemap routes and name them in `createRobots({ sitemaps })`.
- A further required field without a default in the `redirects` collection refuses a rename.
- A slug that a field hook changes is saved without the transaction check.
- One product has one `Offer`; prices of variants are not supported.
- The app owns the cache. Revalidate the tags of `lib/seo.ts` after a publish, unpublish, rename, delete and a settings change (see `payload-revalidate`).

## Reference routing

- [API contract](references/api-contract.md): signatures, option shapes, defaults, log events.
- [Integration](references/integration.md): copy-paste CMS config, page, sitemap, robots and proxy, and the script for documents older than the plugin.
- [Migration from v1 to v2](references/migration-v1-v2.md): read it before you upgrade.

## Verification

After wiring, check the real HTTP output: one `<link rel="canonical">` per page, `jsonLd` absent on noindex pages, `/sitemap.xml` lists only public indexable pages, `/robots.txt` matches the preset and names the site URL of the running server, an old path returns `308` with `Location` and `Cache-Control: no-store`, and an unknown one returns `404`, also with `Cache-Control: no-store`. Run `next build` without `SITE_URL` and `CMS_URL`: it must pass, and list `/sitemap.xml` and `/robots.txt` as `ƒ`.
