# `@nexload-sdk/seo` Integration Guide

End-to-end walkthrough of connecting Payload CMS and Next.js App Router using `@nexload-sdk/seo`. See the [package README](../../../packages/seo/README.md) for full API, presets, and limits.

## Architecture

1. **Payload CMS (`@nexload-sdk/seo/payload`)** stores `meta` fields, `publishedAt`/`contentUpdatedAt` timestamps, the `seo-settings` global, and automatic `redirects` rows.
2. **CMS HTTP endpoints** (owned by your app) expose route lookup (`/seo/route`), global settings (`/seo/settings`), and paginated sitemap sources (`/seo/sitemap/:source`) using `toSeoDocument` and `toRedirectKey` from `@nexload-sdk/seo`.
3. **Next.js App Router (`@nexload-sdk/seo/next`)** maps `seo-settings` with `toSeoSite` and renders `Metadata` + JSON-LD (`resolveSeo`), `sitemap.xml` (`createSitemap`), `robots.txt` (`createRobots`), and `308` redirects in `proxy.ts`.

## 1. Payload CMS configuration

Add to your existing Payload config: configure `@payloadcms/plugin-redirects` before `nexloadSeo`, require `alt` on uploads, and enable database transactions on your adapter. Restrict `settingsAccess.update` to an explicit permission—any signed-in user must not change site-wide indexing:

```ts
import { postgresAdapter } from "@payloadcms/db-postgres";
import { redirectsPlugin } from "@payloadcms/plugin-redirects";
import { nexloadSeo } from "@nexload-sdk/seo/payload";
import { buildConfig } from "payload";

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET!,
  db: postgresAdapter({
    pool: { connectionString: process.env.DATABASE_URI! },
  }),
  collections: [
    {
      slug: "media",
      upload: true,
      fields: [{ name: "alt", type: "text", required: true }],
    },
    {
      slug: "posts",
      versions: { drafts: { autosave: true } },
      fields: [
        { name: "title", type: "text" },
        { name: "slug", type: "text" },
        { name: "content", type: "textarea" },
      ],
    },
  ],
  plugins: [
    redirectsPlugin({ collections: ["posts"] }),
    nexloadSeo({
      siteUrl: "https://example.com",
      uploadsCollection: "media",
      redirects: true,
      sitemapSources: ["posts"],
      settingsAccess: {
        update: ({ req }) => Boolean(req.user?.roles?.includes("seo")),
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

Import `@nexload-sdk/seo/payload/admin.css` in your Payload admin stylesheet for bidirectional search preview styling.

## 2. CMS HTTP endpoints

Expose three read endpoints from your CMS/API layer:

- **`GET /seo/route?path=...`**:
  1. Look up live published documents matching the requested path. If found, return `{ kind: "page", page: toSeoDocument(doc, { path }) }`.
  2. Otherwise, compute `toRedirectKey(path)` and query `redirects` where `from` equals that key. If a target document is published, return `{ kind: "redirect", location: targetPath }`.
  3. Otherwise, return `{ kind: "missing" }`.
- **`GET /seo/settings`**: return `payload.findGlobal({ slug: "seo-settings", depth: 1 })`.
- **`GET /seo/sitemap/posts?page=1`**: query published documents with `draft: false`, `depth: 1`, and return `{ docs: docs.map((doc) => toSeoDocument(doc, { path: ... })), hasNextPage }`.

## 3. Next.js App Router wiring

Always check `res.ok` and throw before parsing instead of passing an error body to `toSeoSite`, because failing open would re-enable indexing.

- **`proxy.ts`**: query `/seo/route?path=...` with `{ cache: "no-store" }`, and scope `export const config = { matcher: ["/blog/:path*"] };` to CMS-backed routes only. When `route.kind === "redirect"`, return `NextResponse.redirect(new URL(route.location, request.url), 308)` with `Cache-Control: no-store`.
- **`app/[...path]/page.tsx`**: call `getSeoRoute(path)` in `generateMetadata` and the page component. If `route.kind !== "page"`, return `{}` in `generateMetadata` and call `notFound()` in the page. Otherwise call `resolveSeo(route.page, toSeoSite(settings, { url }))` to produce `metadata` and `jsonLd`.
- **`app/sitemap.ts`**: export `export const dynamic = "force-dynamic";`, fetch with `cache: "no-store"`, and call `createSitemap({ site, sources: { posts: ... } })`. Consumers that cache must revalidate sitemap/robots on publish, unpublish and settings changes.
- **`app/robots.ts`**: export `export const dynamic = "force-dynamic";`, fetch with `cache: "no-store"`, and call `createRobots({ site })`.

See [`packages/seo/test/fixtures`](../../../packages/seo/test/fixtures) for the runnable CMS server and Next.js fixture used in HTTP integration tests.
