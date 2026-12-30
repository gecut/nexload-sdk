# Overview & Quick Start

SEO contracts, Next.js metadata/sitemap/robots helpers, and a Payload CMS SEO plugin.

**Topic:** overview
**Package:** `@nexload-sdk/seo` v1.1.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/seo/
**Package:** `@nexload-sdk/seo`

**Workspace version:** `1.1.0`

SEO contracts, Next.js metadata/sitemap/robots and a Payload CMS SEO plugin.

[npm](https://www.npmjs.com/package/@nexload-sdk/seo) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/seo)

`@nexload-sdk/seo` ships the SEO publishing path from Payload CMS to Next.js App Router across three independent ESM entries: portable JSON contracts and pure mappers (`.`), Next.js `Metadata`, JSON-LD, sitemap, and robots helpers (`./next`), and a Payload CMS plugin (`./payload`).

## Entries

| Entry | Runtime | Peers | Purpose |
| --- | --- | --- | --- |
| `@nexload-sdk/seo` | Universal (Node / Browser) | None | Portable JSON contracts (`SeoSite`, `SeoDocument`, `SeoRoute`) and pure mappers (`toSeoSite`, `toSeoDocument`, `toRedirectKey`) |
| `@nexload-sdk/seo/next` | Next.js App Router | `next` | `resolveMetadata`, `resolveJsonLd`, `resolveSeo`, `createSitemap`, `createRobots` |
| `@nexload-sdk/seo/payload` | Node.js / Payload CMS | `payload`, `@payloadcms/plugin-seo` | `nexloadSeo` plugin (`meta` fields, `seo-settings` global, Persian labels, `publishedAt`/`contentUpdatedAt`, automatic redirects) |
| `@nexload-sdk/seo/payload/admin.css` | Payload Admin UI | `payload` | Bidirectional/RTL search preview rules (`.nexload-seo-meta`) |

## Installation

```bash
pnpm add @nexload-sdk/seo
```

For automatic redirects (`redirects: true`), also install and configure `@payloadcms/plugin-redirects` **before** `nexloadSeo`.

## Quick Start

### Payload CMS (`payload.config.ts`)

Configure `@payloadcms/plugin-redirects` before `nexloadSeo`, set `serverURL` to your public CMS origin, and restrict `settingsAccess.update` to authorized roles:

```ts
import { redirectsPlugin } from "@payloadcms/plugin-redirects";
import { nexloadSeo } from "@nexload-sdk/seo/payload";
import { buildConfig } from "payload";

export default buildConfig({
  serverURL: process.env.CMS_PUBLIC_URL,
  // collections: users, media (with required `alt`), posts (with unique `slug`)
  // endpoints: seoEndpoints (you own /api/seo/route, /api/seo/settings, /api/seo/sitemap/:source)
  plugins: [
    redirectsPlugin({ collections: ["posts"] }),
    nexloadSeo({
      siteUrl: "https://example.com",
      uploadsCollection: "media",
      redirects: true,
      sitemapSources: ["posts"],
      settingsAccess: {
        update: ({ req }) => Boolean(req.user?.roles?.some((r) => r === "admin" || r === "seo")),
      },
      collections: {
        posts: {
          freshness: ["title", "content"],
          path: (doc) => `/blog/${doc.slug ?? ""}`,
        },
      },
    }),
  ],
});
```

### Next.js App Router (`app/robots.ts`)

Read the public JSON of your CMS endpoints at request time, map the settings with `toSeoSite`, and hand the result to a helper. `connection()` works with and without `cacheComponents: true`, and `next build` then needs neither `CMS_URL` nor `SITE_URL`:

```ts
import type { MetadataRoute } from "next";
import { toSeoSite, type SeoSettingsDoc } from "@nexload-sdk/seo";
import { createRobots } from "@nexload-sdk/seo/next";
import { connection } from "next/server";

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();

  const res = await fetch(`${process.env.CMS_URL}/api/seo/settings`, { cache: "no-store" });
  if (!res.ok) throw new Error(`The CMS answered ${res.status} for the settings`);
  const settings = (await res.json()) as SeoSettingsDoc;

  return createRobots({ site: toSeoSite(settings, { url: process.env.SITE_URL! }) });
}
```

The [guides](./guides/#web-setup) have the page, the sitemap, the proxy and the cached reads.

## What it does not do

* **No built-in HTTP endpoints:** `@nexload-sdk/seo` ships no Payload routes. Your CMS must expose `/api/seo/route`, `/api/seo/settings`, and `/api/seo/sitemap/:source` with `overrideAccess: false` for content reads.
* **No cache invalidation:** The app owns the HTTP reads, the route lookup and the cache. Pair with `@nexload-sdk/payload-revalidate` when caching pages, sitemap, or robots.
* **No slug normalization:** The plugin requires a unique slug field on SEO collections; it does not generate or normalize slugs itself.
* **No direct Payload calls from Next.js:** The root and `./next` entries never import `payload`. Next.js reads public JSON from the CMS over HTTP.
* **Not supported:** Content localization (`config.localization`), `experimental.localizeStatus`, auth collections, an existing `seo-settings` global, existing top-level `meta`, `publishedAt`, or `contentUpdatedAt` fields, an existing `seoAutomatic` field in `redirects`, or an unknown `freshness` name (these throw a startup error).

See [guides](./guides/) for the full CMS endpoints implementation, `sitemap.ts`, `robots.ts`, `proxy.ts`, AI crawler presets, public dates, redirects, Persian URLs, and limits, and the [API reference](./api/) for exports and logging events.

## Next steps

[Production Guides & Recipes](./guides/)

[Optimization](./optimization/)

[Agent usage](./agents/)
