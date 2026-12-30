# Integration Guide

## 1. Payload CMS (`payload.config.ts` & Admin CSS)

Set `serverURL: process.env.CMS_PUBLIC_URL` so upload `url` values are absolute (otherwise relative upload URLs resolve against the storefront origin). Configure `@payloadcms/plugin-redirects` **before** `nexloadSeo` when `redirects: true`, include every SEO collection in its `collections` array, use a database adapter with transactions, and restrict `settingsAccess.update` to an explicit SEO permission (never `() => true` or any signed-in user). Anonymous readers only see published documents, including through Payload's built-in REST API. Only admins can create accounts or assign roles.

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

Keep `settingsAccess.read` public, which is the default. The settings endpoint reads anonymously, so a restricted read breaks pages, sitemap and robots. Slugs are stored decoded so the route lookup and sitemap agree.

`path` also gives the search preview its page URL. A collection without `path`, or a form whose `path` throws because the slug is still empty, shows no URL. The preview keeps the first URL that it gets until the form is opened again, so for a new document it can show an unfinished one.

`freshness` holds names of top-level fields: a field, a field in a row or an unnamed tab, a named tab, or `meta`. Payload does not start if a name does not exist, or if the document does not store the field (a `join` or a `virtual` field).

---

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

Collections without drafts have no `_status` field, so omit the `_status` filter for those collections. If a collection uses `name` instead of `title`, pass `{ ...doc, title: doc.name }` to `toSeoDocument`.

---

## 2. Next.js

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

---

## 3. Documents older than the plugin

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
