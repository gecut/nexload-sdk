# @nexload-sdk/seo

SEO contracts, Next.js metadata/sitemap/robots helpers, and a Payload CMS SEO plugin.

## Install

```bash
pnpm add @nexload-sdk/seo
```

Install the optional peer dependencies required by the entry points you use:

- `@nexload-sdk/seo/next`: `next` (`>=16.0.0 <17.0.0`)
- `@nexload-sdk/seo/payload`: `payload` (`>=3.85.0 <4.0.0`) and `@payloadcms/plugin-seo` (`>=3.85.0 <4.0.0`)
- Automatic redirects (`redirects: true`): `@payloadcms/plugin-redirects` (configured before `nexloadSeo`)

## Entries

| Entry | Runtime | Peers | Purpose |
| --- | --- | --- | --- |
| `@nexload-sdk/seo` | Universal (Node / Browser) | None | Portable JSON contracts (`SeoSite`, `SeoDocument`, `SeoRoute`) and pure mappers (`toSeoSite`, `toSeoDocument`, `toRedirectKey`) |
| `@nexload-sdk/seo/next` | Next.js App Router | `next` | `resolveSeo`, `createSitemap`, `createRobots` |
| `@nexload-sdk/seo/payload` | Node.js / Payload CMS | `payload`, `@payloadcms/plugin-seo` | `nexloadSeo` plugin (`meta` fields, `seo-settings` global, Persian labels, `publishedAt`/`contentUpdatedAt`, automatic redirects) |
| `@nexload-sdk/seo/payload/admin.css` | Payload Admin UI | `payload` | Bidirectional/RTL search preview rules (`.nexload-seo-meta`) |

## CMS setup

Add to your existing Payload config: configure `@payloadcms/plugin-redirects` **before** `nexloadSeo` when `redirects: true`, include every SEO collection in its `collections` array, and require `alt` on your uploads collection. Restrict `settingsAccess.update` to an explicit permission—any signed-in user must not change site-wide indexing:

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
      versions: { drafts: true },
      fields: [
        { name: "title", type: "text" },
        { name: "slug", type: "text" },
        { name: "content", type: "textarea" },
      ],
    },
  ],
  plugins: [
    redirectsPlugin({
      collections: ["posts"],
    }),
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

Import the admin stylesheet in your Payload admin CSS file so the `@payloadcms/plugin-seo` search preview renders RTL/LTR text correctly:

```css
@import "@nexload-sdk/seo/payload/admin.css";
```

## Web setup

### Metadata and JSON-LD (`app/[...path]/page.tsx`)

Always check `res.ok` and throw before parsing instead of passing an error body to `toSeoSite`, because failing open would re-enable indexing.

```tsx
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { toSeoSite, type SeoRoute, type SeoSettingsDoc } from "@nexload-sdk/seo";
import { resolveSeo } from "@nexload-sdk/seo/next";

async function getSeoRoute(path: string): Promise<SeoRoute> {
  const res = await fetch(`${process.env.CMS_URL}/seo/route?path=${encodeURIComponent(path)}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Failed to fetch SEO route: ${res.status}`);
  return (await res.json()) as SeoRoute;
}

async function getSeoSettings(): Promise<SeoSettingsDoc> {
  const res = await fetch(`${process.env.CMS_URL}/seo/settings`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch SEO settings: ${res.status}`);
  return (await res.json()) as SeoSettingsDoc;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ path: string[] }>;
}): Promise<Metadata> {
  const { path: segments } = await params;
  const route = await getSeoRoute(`/${segments.join("/")}`);
  if (route.kind !== "page") return {};

  const site = toSeoSite(await getSeoSettings(), { url: process.env.SITE_URL! });
  return resolveSeo(route.page, site).metadata;
}

export default async function Page({ params }: { params: Promise<{ path: string[] }> }) {
  const { path: segments } = await params;
  const route = await getSeoRoute(`/${segments.join("/")}`);
  if (route.kind !== "page") notFound();

  const site = toSeoSite(await getSeoSettings(), { url: process.env.SITE_URL! });
  const { jsonLd } = resolveSeo(route.page, site);

  return (
    <main>
      <h1>{route.page.title}</h1>
      {jsonLd ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      ) : null}
    </main>
  );
}
```

### Sitemap (`app/sitemap.ts`)

Use `dynamic = "force-dynamic"` and `cache: "no-store"` so Next.js does not prerender stale output; consumers that cache must revalidate sitemap/robots on publish, unpublish and settings changes.

```ts
import type { MetadataRoute } from "next";
import { toSeoSite, type SeoDocument, type SeoSettingsDoc } from "@nexload-sdk/seo";
import { createSitemap } from "@nexload-sdk/seo/next";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const settingsRes = await fetch(`${process.env.CMS_URL}/seo/settings`, { cache: "no-store" });
  if (!settingsRes.ok) throw new Error(`Failed to fetch SEO settings: ${settingsRes.status}`);
  const settings = (await settingsRes.json()) as SeoSettingsDoc;
  const site = toSeoSite(settings, { url: process.env.SITE_URL! });

  const generate = createSitemap({
    site,
    sources: {
      posts: async (page) => {
        const res = await fetch(`${process.env.CMS_URL}/seo/sitemap/posts?page=${page}`, {
          cache: "no-store",
        });
        if (!res.ok) throw new Error(`Sitemap source failed: ${res.status}`);
        return (await res.json()) as { docs: SeoDocument[]; hasNextPage: boolean };
      },
    },
  });

  return generate();
}
```

### Robots (`app/robots.ts`)

```ts
import type { MetadataRoute } from "next";
import { toSeoSite, type SeoSettingsDoc } from "@nexload-sdk/seo";
import { createRobots } from "@nexload-sdk/seo/next";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const settingsRes = await fetch(`${process.env.CMS_URL}/seo/settings`, { cache: "no-store" });
  if (!settingsRes.ok) throw new Error(`Failed to fetch SEO settings: ${settingsRes.status}`);
  const settings = (await settingsRes.json()) as SeoSettingsDoc;
  const site = toSeoSite(settings, { url: process.env.SITE_URL! });

  return createRobots({ site });
}
```

### Route lookup and 308 redirects (`proxy.ts`)

On the CMS/API side, check live published routes first, then normalize unknown paths with `toRedirectKey(path)` to query the `redirects` collection. On the Next.js side, issue a `308` permanent redirect with `Cache-Control: no-store` from `proxy.ts`, and scope `config.matcher` to CMS-backed routes only:

```ts
import { NextResponse, type NextRequest } from "next/server";
import type { SeoRoute } from "@nexload-sdk/seo";

export async function proxy(request: NextRequest) {
  const res = await fetch(
    `${process.env.CMS_URL}/seo/route?path=${encodeURIComponent(request.nextUrl.pathname)}`,
    { cache: "no-store" },
  );
  if (!res.ok) return NextResponse.next();

  const route = (await res.json()) as SeoRoute;
  if (route.kind === "redirect") {
    const response = NextResponse.redirect(new URL(route.location, request.url), 308);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/blog/:path*"],
};
```

## Indexing vs crawling

- **`seo-settings.general.indexing`** (default `true`): controls search engine indexing. When `false`, `resolveSeo` emits `robots: { index: false, ... }` and returns `jsonLd: null`, `createSitemap` returns `[]`, and `createRobots` omits the `sitemap` URL.
- **Document `meta.noIndex` / `meta.noFollow` / `meta.noSnippet`**: per-page overrides. `resolveSeo` sets `max-image-preview: "large"` by default and `nosnippet: true` when `meta.noSnippet` is enabled. Non-indexable or non-self-canonical documents are excluded from the sitemap and JSON-LD.
- **`seo-settings.robots`**: controls `robots.txt` crawler rules independently of `indexing`.

## AI crawler presets

| Preset | Search agents (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`) | Training agents (`GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, `CCBot`) |
| --- | --- | --- |
| `allow-all` | Allowed (follows `*` baseline disallows) | Allowed (follows `*` baseline disallows) |
| `search-only` (default) | Allowed (follows `*` baseline disallows) | Disallowed (`Disallow: /`) |
| `block-all-ai` | Disallowed (`Disallow: /`) | Disallowed (`Disallow: /`) |

Custom `robots.rules` entries cannot re-open an agent blocked by the active preset.

## Cache ownership

The consumer owns HTTP reads, route lookup, and cache invalidation. When a document is published, unpublished, or renamed—or when `seo-settings` or a `redirects` row changes—invalidate:

- The current document path and any historical/redirected paths
- `/sitemap.xml` and `/robots.txt`
- Cached `seo-settings` reads

Pair with `@nexload-sdk/payload-revalidate` for transaction-safe cache invalidation.

## Limits

- **Transactions & redirects:** Automatic redirects require database transactions (writes are rejected otherwise); `@payloadcms/plugin-redirects` must be configured before `nexloadSeo` and its `collections` must include every SEO collection.
- **Not supported in v1 (startup error):** Payload content localization (`config.localization`), `experimental.localizeStatus`, auth collections, an existing `seo-settings` global, an existing top-level `meta`, `publishedAt` or `contentUpdatedAt` field.
- **Known limitations:**
  - Two concurrent renames of the same document can record only one redirect (no row locking).
  - Local API `payload.restoreVersion({ draft: true })` in Payload 3.86 drops the draft flag and publishes.
  - Unpublish then republish at a new path needs a manual redirect.
  - Single sitemap file with a warning at `45,000` URLs (each source also stops after `1,000` pages and is treated as failed).
  - Next.js 16 writes sitemap URLs into XML unescaped, so the package escapes them (`&`, `<`, `>`, `"`, `'`).
- **Admin CSS:** Import `@nexload-sdk/seo/payload/admin.css` from the Payload admin stylesheet.

## Logging events

Structured logs use `@nexload-sdk/logger` child loggers (`module: "seo-next"` in `@nexload-sdk/seo/next`, `module: "payload-seo"` in `@nexload-sdk/seo/payload`):

| Event | Level | Where | Meaning |
| --- | --- | --- | --- |
| `seo.sitemap.source_failed` | `warn` | `createSitemap` | One sitemap source threw or exceeded 1,000 pages; remaining sources still emit |
| `seo.sitemap.size_warning` | `warn` | `createSitemap` | Total sitemap entries reached `45,000` |
| `seo.schema.offer_skipped` | `warn` | `resolveSeo` | Product `Offer` omitted from JSON-LD due to invalid or negative price |
| `seo.redirect.written` | `info` | `nexloadSeo` | Automatic reference redirect row created on published path change |
| `seo.redirect.preserved` | `info` | `nexloadSeo` | Existing redirect row kept untouched on published path change |
