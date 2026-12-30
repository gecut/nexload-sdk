# @nexload-sdk/seo

SEO contracts, Next.js metadata/sitemap/robots helpers, and a Payload CMS SEO plugin.

## Install

```bash
pnpm add @nexload-sdk/seo
```

Install the optional peer dependencies required by the entry points you use:

- `@nexload-sdk/seo/next`: `next` (`>=16.4.5 <17.0.0`)
- `@nexload-sdk/seo/payload`: `payload` (`>=3.95.0 <4.0.0`) and `@payloadcms/plugin-seo` (`>=3.95.0 <4.0.0`)
- Automatic redirects (`redirects: true`): `@payloadcms/plugin-redirects` (configured before `nexloadSeo`)

The package is ESM-only and needs Node `^22.23.5 || ^24.22.3 || >=26.13.1`.

To upgrade from version 1, follow the [migration](https://github.com/gecut/nexload-sdk/blob/main/skills/seo/references/migration-v1-v2.md): some defaults changed, and automatic redirects add a database column.

## Entries

| Entry | Runtime | Peers | Purpose |
| --- | --- | --- | --- |
| `@nexload-sdk/seo` | Universal (Node / Browser) | None | Portable JSON contracts (`SeoSite`, `SeoDocument`, `SeoRoute`) and pure mappers (`toSeoSite`, `toSeoDocument`, `toRedirectKey`) |
| `@nexload-sdk/seo/next` | Next.js App Router | `next` | `resolveMetadata`, `resolveJsonLd`, `resolveSeo` (both in one call), `createSitemap`, `createRobots` |
| `@nexload-sdk/seo/payload` | Node.js / Payload CMS | `payload`, `@payloadcms/plugin-seo` | `nexloadSeo` plugin (`meta` fields, `seo-settings` global, Persian labels, `publishedAt`/`contentUpdatedAt`, automatic redirects, the page URL in the search preview) |
| `@nexload-sdk/seo/payload/admin.css` | Payload Admin UI | `payload` | Bidirectional/RTL search preview rules (`.nexload-seo-meta`) |

## CMS setup

Add to your existing Payload config: set `serverURL: process.env.CMS_PUBLIC_URL` so upload `url` values are absolute (otherwise relative upload URLs resolve against the storefront origin). Configure `@payloadcms/plugin-redirects` **before** `nexloadSeo` when `redirects: true`, include every SEO collection in its `collections` array, require `alt` on your uploads collection, and restrict `settingsAccess.update` to an explicit permission—any signed-in user must not change site-wide indexing. Anonymous readers only see published documents, including through Payload's built-in REST API. Only admins can create accounts or assign roles:

```ts
// src/payload.config.ts
import { postgresAdapter } from "@payloadcms/db-postgres";
import { redirectsPlugin } from "@payloadcms/plugin-redirects";
import { nexloadSeo } from "@nexload-sdk/seo/payload";
import { buildConfig } from "payload";
import type { Access, FieldAccess, PayloadRequest } from "payload";
// src/modules/seo/index.ts re-exports seoEndpoints from ./seo.endpoint
import { seoEndpoints } from "./modules/seo";

const hasRole = (req: PayloadRequest, role: "admin" | "seo") =>
  Array.isArray(req.user?.roles) && (req.user.roles as string[]).includes(role);
const isAdmin: Access = ({ req }) => hasRole(req, "admin");
const isAdminField: FieldAccess = ({ req }) => hasRole(req, "admin");
const isAdminOrSelf: Access = ({ req }) =>
  hasRole(req, "admin") || (req.user ? { id: { equals: req.user.id } } : false);

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET!,
  serverURL: process.env.CMS_PUBLIC_URL,
  db: postgresAdapter({
    pool: { connectionString: process.env.DATABASE_URI! },
  }),
  collections: [
    {
      slug: "users",
      auth: true,
      access: {
        create: isAdmin,
        update: isAdminOrSelf,
        delete: isAdmin,
        read: isAdminOrSelf,
      },
      fields: [
        {
          name: "roles",
          type: "select",
          hasMany: true,
          options: ["admin", "seo"],
          saveToJWT: true,
          access: {
            create: isAdminField,
            update: isAdminField,
          },
        },
      ],
    },
    {
      slug: "media",
      upload: true,
      access: { read: () => true },
      fields: [{ name: "alt", type: "text", required: true }],
    },
    {
      slug: "posts",
      versions: { drafts: true },
      access: {
        read: ({ req }) => (req.user ? true : { _status: { equals: "published" } }),
      },
      fields: [
        { name: "title", type: "text" },
        {
          name: "slug",
          type: "text",
          required: true,
          unique: true,
          index: true,
          validate: (value: unknown) =>
            (typeof value === "string" && /^[^\s%/?#]+$/u.test(value)) ||
            "Slug must not contain spaces, %, /, ? or #",
        },
        { name: "content", type: "textarea" },
      ],
    },
  ],
  endpoints: seoEndpoints,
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
        update: ({ req }) => hasRole(req, "admin") || hasRole(req, "seo"),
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

Slugs are stored decoded so the route lookup and sitemap agree.

`path` also gives the search preview its page URL. A collection without `path`, or a form whose `path` throws because the slug is still empty, shows no URL. The preview keeps the first URL that it gets until the form is opened again, so for a new document it can show an unfinished one.

`freshness` holds names of top-level fields: a field, a field in a row or an unnamed tab, a named tab, or `meta`. Payload does not start if a name does not exist, or if the document does not store the field (a `join` or a `virtual` field).

## CMS endpoints (you own these)

This package ships no HTTP endpoints; your Payload CMS must expose `/api/seo/route`, `/api/seo/settings`, and `/api/seo/sitemap/:source` as public JSON (for example from `src/modules/seo/seo.endpoint.ts`). Payload's Local API defaults to `overrideAccess: true`, which would leak restricted documents, so every content read below passes `overrideAccess: false` with no user and filters draft collections to published documents (`draft: false` and `_status: { equals: "published" }`). Denied reads in the route endpoint pass `disableErrors: true` so a null or empty result returns `{ kind: "missing" }`. In the sitemap endpoint, keep errors enabled: a failed source must fail the sitemap, because an empty answer would look like a site without pages. Redirect rows may be read with `overrideAccess: true`, provided the redirect target is re-read with `overrideAccess: false` and verified published (otherwise return `{ kind: "missing" }`). Mapping happens on the CMS side so the endpoint owns the `path` rule and the Next.js app never calls `getPayload`. Run `payload generate:types` for typed documents.

```ts
// src/modules/seo/seo.endpoint.ts
import { toRedirectKey, toSeoDocument } from "@nexload-sdk/seo";
import type { Endpoint } from "payload";

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

const pathForPost = (doc: Record<string, unknown>) => `/blog/${String(doc.slug ?? "")}`;

export const seoEndpoints: Endpoint[] = [
  {
    path: "/seo/route",
    method: "get",
    handler: async (req) => {
      const rawPath = req.searchParams.get("path") ?? "/";
      const requestPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
      const lastSegment = requestPath.split("/").filter(Boolean).at(-1);

      if (lastSegment) {
        const slug = safeDecodeSegment(lastSegment);
        const posts = await req.payload.find({
          collection: "posts",
          where: {
            and: [{ slug: { equals: slug } }, { _status: { equals: "published" } }],
          },
          draft: false,
          depth: 1,
          limit: 1,
          overrideAccess: false,
          disableErrors: true,
        });

        const doc = posts?.docs?.[0];
        if (doc && toRedirectKey(pathForPost(doc)) === toRedirectKey(requestPath)) {
          return Response.json({
            kind: "page",
            page: toSeoDocument(doc, { path: pathForPost(doc) }),
          });
        }
      }

      const redirects = await req.payload.find({
        collection: "redirects",
        where: { from: { equals: toRedirectKey(requestPath) } },
        depth: 0,
        limit: 1,
        overrideAccess: true,
      });

      const row = redirects.docs[0];
      const ref = row?.to?.reference;
      if (row?.to?.type === "reference" && ref?.relationTo === "posts" && ref.value) {
        const targetId = typeof ref.value === "object" ? ref.value.id : ref.value;
        const targets = await req.payload.find({
          collection: "posts",
          where: {
            and: [{ id: { equals: targetId } }, { _status: { equals: "published" } }],
          },
          draft: false,
          depth: 0,
          limit: 1,
          overrideAccess: false,
          disableErrors: true,
        });

        const target = targets?.docs?.[0];
        if (target?.slug) {
          return Response.json({
            kind: "redirect",
            location: pathForPost(target),
          });
        }
      }

      if (row?.to?.type === "custom" && row.to.url) {
        return Response.json({ kind: "redirect", location: row.to.url });
      }

      return Response.json({ kind: "missing" });
    },
  },
  {
    path: "/seo/settings",
    method: "get",
    handler: async (req) => {
      const settings = await req.payload.findGlobal({
        slug: "seo-settings",
        depth: 1,
        overrideAccess: false,
      });
      return Response.json(settings);
    },
  },
  {
    path: "/seo/sitemap/:source",
    method: "get",
    handler: async (req) => {
      if (req.routeParams?.source !== "posts") {
        return Response.json({ error: "Unknown sitemap source" }, { status: 404 });
      }

      const pageParam = Number(req.searchParams.get("page") ?? "1");
      const page = Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;

      const posts = await req.payload.find({
        collection: "posts",
        where: { _status: { equals: "published" } },
        draft: false,
        depth: 1,
        limit: 100,
        page,
        overrideAccess: false,
      });

      return Response.json({
        docs: posts.docs.map((doc) => toSeoDocument(doc, { path: pathForPost(doc) })),
        hasNextPage: posts.hasNextPage,
      });
    },
  },
];
```

## Page data

`toSeoDocument(doc, { path, entity, breadcrumbs })` takes the data of the page type. For a product:

```ts
toSeoDocument(product, {
  path: `/shop/${product.slug}`,
  entity: {
    kind: "product",
    sku: product.sku,
    images: product.images,
    inStock: product.stock > 0,
    price: { amount: product.price, unit: "IRT" },
    // All of these are optional.
    brand: { name: product.brand },
    gtin: "04006381333931",
    mpn: "X-1",
    color: ["black", "white"],
    material: "leather",
    size: ["42", "43"],
    additionalProperty: [{ name: "season", value: "winter" }],
    aggregateRating: { value: 4.5, count: 12 },
  },
});
```

- `Product.name` is the title of the document. The meta title is for search results only.
- `price` becomes an `Offer` in IRR. An invalid or negative price leaves the `Offer` out and logs `seo.schema.offer_skipped`.
- `aggregateRating.value` is between 1 and `best`, which is 5 if you leave it out. A `count` of 0 gives no rating. Any other invalid rating is left out and logs `seo.schema.rating_skipped`.
- Empty texts and empty lists are left out.
- One product has one `Offer`. A `ProductGroup` with a price for each variant is not supported.

`toSeoSite(settings, { url, locale: "fa_IR" })` sets the language of the pages: `openGraph.locale` (`fa_IR`) and `inLanguage` in the JSON-LD (`fa-IR`). Both spellings are accepted. Without `locale`, neither is written.

Without a site name in the settings, the JSON-LD uses the name of the organization, then the host name. The host name of a domain with other than ASCII letters reads `xn--...`, so set a site name there.

`resolveMetadata(doc, site)` and `resolveJsonLd(doc, site, { logger? })` do one half each, so `generateMetadata` does not build JSON-LD and does not log a bad price a second time. `resolveSeo` returns `{ metadata, jsonLd }`.

URLs are encoded once. `: @ , ; = + $ &` stay as they are in a path, an absolute URL stays as you wrote it (only a lone `%` becomes `%25`), and an image that starts with `//` keeps its host. `canonicalUrl: "/a/"` on the page `/a` is the page itself.

## Web setup

These recipes work with Next.js 16 with and without `cacheComponents: true`. Each route waits for a request with `await connection()` before it reads the CMS or the environment. So `next build` needs neither `CMS_URL` nor `SITE_URL`, and an image that is built once serves the site URL of the server that runs it. Do not read `SITE_URL` in a page, a layout (`metadataBase`) or a route that Next.js prerenders: the output keeps the value of the build. Do not read it at module level either, such as `const site = toSeoSite(settings, { url: process.env.SITE_URL! })` at the top of `lib/seo.ts`. `next build` loads that module, so a build without `SITE_URL` fails.

The recipes are for an app without `basePath`: a site URL is an origin without a path. They use `@nexload-sdk/logger` in `proxy.ts`, so add it to the app (`pnpm add @nexload-sdk/logger`).

Do not export `dynamic = "force-dynamic"`. `next build` refuses it with `cacheComponents: true`.

### CMS reads (`lib/seo.ts`)

A function with `"use cache"` stores what it returns, but not an error. So always check `res.ok` and throw: a failed read is then never stored, and an error body never reaches `toSeoSite`, where it would turn indexing on again.

```ts
import { cacheLife, cacheTag } from "next/cache";
import {
  toSeoSite,
  type SeoDocument,
  type SeoRoute,
  type SeoSettingsDoc,
  type SeoSite,
} from "@nexload-sdk/seo";

async function readCms<T>(path: string): Promise<T> {
  const res = await fetch(`${process.env.CMS_URL}/api/seo${path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`The CMS answered ${res.status} for ${path}`);
  return (await res.json()) as T;
}

export async function getSeoSettings(): Promise<SeoSettingsDoc> {
  "use cache";
  cacheTag("seo-settings");
  cacheLife("hours");
  return readCms("/settings");
}

export async function getSeoRoute(path: string): Promise<SeoRoute> {
  "use cache";
  cacheTag("posts");
  const route = await readCms<SeoRoute>(`/route?path=${encodeURIComponent(path)}`);
  // An unknown address may become a page soon, so keep that answer only for seconds.
  if (route.kind === "page") cacheLife("hours");
  else cacheLife("seconds");
  return route;
}

export async function getSitemapPage(
  source: string,
  page: number,
): Promise<{ docs: SeoDocument[]; hasNextPage: boolean }> {
  "use cache";
  cacheTag(source);
  cacheLife("hours");
  return readCms(`/sitemap/${source}?page=${page}`);
}

// No "use cache" here: a stored site would keep an old SITE_URL.
export async function getSite(): Promise<SeoSite> {
  return toSeoSite(await getSeoSettings(), { url: process.env.SITE_URL! });
}
```

Without `cacheComponents`, leave out `"use cache"`, `cacheTag` and `cacheLife`, and wrap `getSeoSettings` and `getSeoRoute` in `cache` from `react`, so that a page reads each of them once.

### Metadata and JSON-LD (`app/blog/[slug]/page.tsx`)

```tsx
import type { Metadata } from "next";
import { resolveJsonLd, resolveMetadata } from "@nexload-sdk/seo/next";
import { notFound, permanentRedirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { getSeoRoute, getSite } from "../../../lib/seo";

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const route = await getSeoRoute(`/blog/${slug}`);
  return route.kind === "page" ? resolveMetadata(route.page, await getSite()) : {};
}

export default function Page({ params }: PageProps) {
  return (
    <Suspense fallback={null}>
      <Post params={params} />
    </Suspense>
  );
}

async function Post({ params }: PageProps) {
  await connection();
  const { slug } = await params;
  const route = await getSeoRoute(`/blog/${slug}`);
  // proxy.ts answers both cases first. They get here only when its own lookup failed.
  if (route.kind === "redirect") permanentRedirect(route.location);
  if (route.kind === "missing") notFound();

  const jsonLd = resolveJsonLd(route.page, await getSite());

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

This page is streamed, so its status is 200 before the CMS has answered, also when it calls `notFound()` or `permanentRedirect()`. The 404 of an unknown address and the 308 of an old one come from `proxy.ts` below. Keep both calls in the page: when the lookup of `proxy.ts` fails and the page can read the CMS, an old address then still leads to the new one (`<meta http-equiv="refresh">` in the streamed page) and is not marked `noindex`.

### Sitemap (`app/sitemap.ts`)

```ts
import type { MetadataRoute } from "next";
import { createSitemap } from "@nexload-sdk/seo/next";
import { connection } from "next/server";

import { getSite, getSitemapPage } from "../lib/seo";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();

  const generate = createSitemap({
    site: await getSite(),
    sources: { posts: (page) => getSitemapPage("posts", page) },
  });

  return generate();
}
```

- `createSitemap` reads all pages of each source. The sources run at the same time, and their order decides the order of the entries. Of two entries with one URL, the first one stays.
- A source that fails makes the whole sitemap fail with `Sitemap sources failed: <names>` and the error as `cause`, so that Next.js never stores a partial one.
- `onSourceError: "skip"` logs `seo.sitemap.source_failed` and returns the entries of the other sources. It throws only if every source fails. Use it only for a sitemap that is not cached.
- Without `connection()`, Next.js can run the sitemap during `next build`. An unreachable CMS then fails the build. This is on purpose.
- To cache the whole sitemap, call `createSitemap` inside a function with `"use cache"` that takes the site as an argument, so that a new `SITE_URL` makes a new entry. Keep the default `onSourceError`. `"skip"` would store the partial list for the whole lifetime of the entry.
- `connection()`, `notFound()` and `redirect()` also work inside a source: their signal reaches Next.js.

One file can hold 50,000 URLs. For more, write one route for each part, such as `app/sitemap.ts` and `app/products/sitemap.ts`, each with its own sources, and name them all in `robots.txt`:

```ts
createRobots({ site, sitemaps: ["/sitemap.xml", "/products/sitemap.xml"] });
```

### Robots (`app/robots.ts`)

```ts
import type { MetadataRoute } from "next";
import { createRobots } from "@nexload-sdk/seo/next";
import { connection } from "next/server";

import { getSite } from "../lib/seo";

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return createRobots({ site: await getSite() });
}
```

### Route lookup, 308 redirects and 404 (`proxy.ts`)

On the CMS side, check live published routes first, then look up `toRedirectKey(path)` in the `redirects` collection. On the Next.js side, `proxy.ts` answers before the page starts to stream. It sends a permanent redirect with `Cache-Control: no-store`, and the not-found page with the status 404 for an unknown address, also with `Cache-Control: no-store`: a CDN would else keep it after the page is published.

```ts
import { logger } from "@nexload-sdk/logger";
import type { SeoRoute } from "@nexload-sdk/seo";
import { NextResponse, type NextRequest } from "next/server";

const log = logger.child({ module: "proxy" });

async function lookUpRoute(path: string): Promise<SeoRoute | undefined> {
  const startedAt = performance.now();
  try {
    const res = await fetch(`${process.env.CMS_URL}/api/seo/route?path=${encodeURIComponent(path)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) throw new Error(`The CMS answered ${res.status}`);
    return (await res.json()) as SeoRoute;
  } catch (err) {
    log.warn(
      {
        err,
        event: "cms.lookup.failed",
        path,
        outcome: "failure",
        durationMs: performance.now() - startedAt,
      },
      "Route lookup failed, the page answers instead",
    );
    return undefined;
  }
}

export async function proxy(request: NextRequest) {
  const route = await lookUpRoute(request.nextUrl.pathname);
  // Without an answer of the CMS, let the page try: it may be in the cache.
  if (!route) return NextResponse.next();

  if (route.kind === "missing") {
    // Without `no-store`, Next.js lets a shared cache keep this 404 for a year, also after the page is published.
    return NextResponse.rewrite(new URL("/_not-found", request.url), {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (route.kind === "redirect") {
    const response = NextResponse.redirect(new URL(route.location, request.url), 308);
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/blog/:slug"],
};
```

Do not start the app with `next start -H 127.0.0.1`: Next.js then sends this rewrite as a request to itself. The 404 loses its `no-store`, and behind a proxy that sends `X-Forwarded-Proto: https` it becomes a 500. Use `-H localhost`, `-H 0.0.0.0` or no `-H`.

The matcher must hold every address that the CMS answers and no other one. `/blog/:slug` leaves out a list page at `/blog`, which the CMS does not know and `proxy.ts` would answer with 404.

When the lookup fails or takes longer than 3 seconds, `proxy.ts` writes one `warn` and the page answers. While the CMS is down, a page in the cache is still served. A page that is not in the cache is streamed as an error with the status 200. If a real 503 matters more to you than the cached pages, return `new NextResponse(null, { status: 503 })` instead of `NextResponse.next()` when `route` is `undefined`.

## Indexing vs crawling

- **`seo-settings.general.indexing`** (default `true`): controls search engine indexing. When `false`, the metadata has `robots: { index: false, ... }`, the JSON-LD is `null`, `createSitemap` returns `[]`, and `createRobots` omits the `sitemap` URL.
- **Document `meta.noIndex` / `meta.noFollow` / `meta.noSnippet`**: per-page overrides. The metadata sets `max-image-preview: "large"` by default and `nosnippet: true` when `meta.noSnippet` is enabled. Non-indexable or non-self-canonical documents are excluded from the sitemap and JSON-LD.
- **`seo-settings.robots`**: controls `robots.txt` crawler rules independently of `indexing`.

## AI crawler presets

| Preset | Search agents (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`) | Training agents (`GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, `CCBot`) |
| --- | --- | --- |
| `allow-all` | Allowed (follows `*` baseline disallows) | Allowed (follows `*` baseline disallows) |
| `search-only` (default) | Allowed (follows `*` baseline disallows) | Disallowed (`Disallow: /`) |
| `block-all-ai` | Disallowed (`Disallow: /`) | Disallowed (`Disallow: /`) |

Custom `robots.rules` entries cannot re-open an agent blocked by the active preset.

A crawler that has a group of its own ignores the group `*`. So a custom rule for `*`, and each common `disallow`, goes into every group that no preset blocks. A shared `allow` goes along only if it opens a part of a shared `disallow` and no `disallow` of the group covers it. If `*` closes the whole site and one crawler may still read it, add the path `/` to `allow` in the rule of that crawler.

## Public dates

`publishedAt` is the time when a document became public for the first time. `contentUpdatedAt` is the time of the last public change of a `freshness` field. The sitemap, Open Graph and the JSON-LD use both.

| Write | `publishedAt` | `contentUpdatedAt` |
| --- | --- | --- |
| First publish | the date given with this save or with the draft, else the current time | the given date, else `publishedAt` |
| Publish after an unpublish | stays | the current time |
| Public save of a document that is older than the plugin | the given date, else its `createdAt` | the given date, else empty until a `freshness` field changes |
| Public save with a changed `freshness` field | stays | the current time |
| Other public save | stays | stays |
| Draft save | stays | stays |

Only a call with `overrideAccess: true`, the default of the Local API, can give a date, for example in an import. A stored date is never replaced by a given one. A copy of a document counts as a new document and does not take the dates of the original.

### Documents older than the plugin

These documents have no `publishedAt` until their next public save. This script fills it for all published posts:

```ts
// Or the date of your old system. It must return a date for every post, or the loop does not end.
const originalDate = (post: { createdAt: string }) => post.createdAt;

for (;;) {
  const { docs } = await payload.find({
    collection: "posts",
    where: { and: [{ publishedAt: { exists: false } }, { _status: { equals: "published" } }] },
    depth: 0,
    limit: 100,
    overrideAccess: true,
  });
  if (docs.length === 0) break;
  for (const post of docs) {
    await payload.db.updateOne({
      collection: "posts",
      id: post.id,
      // `updatedAt: null` keeps the stored value. Without it, the database sets the current time.
      data: { publishedAt: originalDate(post), updatedAt: null },
      returning: false,
    });
  }
}
```

- Do not use `payload.update` here. It starts from the newest version, so a pending draft would replace the published content and the page would go offline.
- For a collection without drafts, leave out the `_status` filter.
- No hook runs, so revalidate the cached pages afterwards. The admin shows the date after the next save of the document.
- `updatedAt: null` is tested on Postgres and SQLite, not on MongoDB.

The script does not select these documents:

- Documents with a wrong stored date, for example the time of an import. `payload.update` never replaces a stored date. Use the same `payload.db.updateOne` call with a filter of your own, and put `publishedAt` and `contentUpdatedAt` in `data`.
- Documents that were unpublished before the plugin came. Their next publish sets the current time. To keep the old date, write both dates in the same way.
- Documents in the trash. Add `trash: true` to `payload.find`.

## Redirects

With `redirects: true`, a rename of a public document writes a redirect from the old path in the same transaction. Drafts and autosaves write none. The row points to the document, not to a path, so two renames never make a chain.

What happens if the old path already has a redirect:

| Row for the old path | Result | Event |
| --- | --- | --- |
| Points to a custom URL or to this document | kept | `seo.redirect.preserved` (`info`) |
| Its target is gone | replaced | `seo.redirect.replaced`, `reason: "target-missing"` |
| The plugin wrote it for another document | replaced | `seo.redirect.replaced`, `reason: "path-reused"` |
| A person wrote or saved it, and it points to another document | kept | `seo.redirect.preserved` (`warn`), `reason: "other-document"` |

The hidden checkbox `seoAutomatic` of the `redirects` collection marks the rows of the plugin. It becomes `false` as soon as somebody saves the row. On SQL it is the column `seo_automatic`, so create and run a migration before you start the new CMS.

- `from` is stored as `toRedirectKey` writes it: `/old/`, `/%D8%B3` and `https://example.com/old?a=1` become `/old`, `/س` and `/old`. The query is dropped, so a redirect from `/search?q=x` answers for `/search`. A query without a path, such as `/?p=12`, stays as it is and matches no request. A URL of another site stays as it is.
- If the collection requires `type` and has no default, the plugin writes `"308"`, or `"301"` if `"308"` is not offered. The proxy above always answers 308.
- A further required field without a default in the `redirects` collection refuses the rename with a `ValidationError`.
- The plugin asks for a transaction only if it sees the new path before the field hooks run. A slug that a field hook changes is saved without this check, also on a database without transactions.

## Cache ownership

The app owns the HTTP reads, the route lookup and the cache. The package holds no cache directive. Revalidate the tags of `lib/seo.ts` after these changes:

| Change in the CMS | Tags |
| --- | --- |
| A document is published, changed, renamed, unpublished or deleted | the slug of its collection, such as `posts` |
| An author, an image or another document that these documents show is changed | the same slug, such as `posts` |
| `seo-settings` or an image that it shows is saved | `seo-settings` |
| A row of `redirects` is saved | none: `proxy.ts` reads the lookup without a cache |

The routes `/sitemap.xml` and `/robots.txt` are made on each request from these entries, so they need no tag or path of their own. The CMS endpoints read with `depth: 1`, so an entry also holds author names and image URLs. If nobody revalidates the tag, such a change shows only after the hourly refresh of `"hours"`. If you cache the whole sitemap, give that entry the tags of all its sources and `seo-settings`.

[`@nexload-sdk/payload-revalidate`](https://github.com/gecut/nexload-sdk/tree/main/packages/payload-revalidate) sends these tags after the commit, and its handler calls `revalidateTag(tag, "max")`. With `"max"`, the next visit still gets the old entry while Next.js makes the new one. If the CMS is down at that moment, the old entry stays until its `cacheLife` ends, which is one day with `"hours"`.

By default, `"use cache"` keeps its entries in the memory of each server, so one request to revalidate reaches only one of several replicas. Send it to each of them, or share the entries and tags with [`cacheHandlers`](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheHandlers); otherwise the other replicas show the change only after their own hourly refresh.

## Limits

- **Transactions & redirects:** Automatic redirects require database transactions: without them, a public write that changes the document path is rejected (other edits still save); `@payloadcms/plugin-redirects` must be configured before `nexloadSeo` and its `collections` must include every SEO collection.
- **Not supported (startup error):** Payload content localization (`config.localization`), `experimental.localizeStatus`, auth collections, an existing `seo-settings` global, an existing top-level `meta`, `publishedAt` or `contentUpdatedAt` field, an existing `seoAutomatic` field in `redirects`, a `freshness` name that is not a top-level field.
- **Known limitations:**
  - Two concurrent renames of the same document can record only one redirect (no row locking).
  - Local API `payload.restoreVersion({ draft: true })` in Payload 3.97 drops the draft flag and publishes.
  - Unpublish then republish at a new path needs a manual redirect.
  - `createSitemap` does not split. It warns at 45,000 URLs, and a source with more than 1,000 pages fails. See [Sitemap](#sitemap-appsitemapts) for several files.
  - Next.js 16 writes sitemap URLs into XML unescaped, so the package escapes them (`&`, `<`, `>`, `"`, `'`).
- **Admin CSS:** Import `@nexload-sdk/seo/payload/admin.css` from the Payload admin stylesheet.

## Logging events

Structured logs use `@nexload-sdk/logger` child loggers (`module: "seo-next"` in `@nexload-sdk/seo/next`, `module: "payload-seo"` in `@nexload-sdk/seo/payload`):

| Event | Level | Where | Meaning |
| --- | --- | --- | --- |
| `seo.sitemap.source_failed` | `warn` | `createSitemap` | Only with `onSourceError: "skip"`: a source failed or has more than 1,000 pages, and its entries are missing |
| `seo.sitemap.size_warning` | `warn` | `createSitemap` | The sitemap has 45,000 entries or more. The text says if it is over the limit of 50,000 |
| `seo.schema.offer_skipped` | `warn` | `resolveJsonLd`, `resolveSeo` | The `Offer` is left out: invalid or negative price |
| `seo.schema.rating_skipped` | `warn` | `resolveJsonLd`, `resolveSeo` | The rating is left out: invalid value or count |
| `seo.redirect.written` | `info` | `nexloadSeo` | A rename wrote a redirect |
| `seo.redirect.replaced` | `info` | `nexloadSeo` | A rename replaced the redirect of the old path. `reason` is `target-missing` or `path-reused` |
| `seo.redirect.preserved` | `info`, `warn` | `nexloadSeo` | A rename kept the redirect of the old path. `warn` with `reason: "other-document"`: the old path leads to another page |

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/seo/skills/`:

- `seo` — `skills/seo/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.
