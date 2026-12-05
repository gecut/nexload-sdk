# `@nexload-sdk/seo` Integration Guide

End-to-end walkthrough of connecting Payload CMS and Next.js App Router using `@nexload-sdk/seo`. See the [package README](../../../packages/seo/README.md) for full API, presets, and limits.

## Architecture

1. **Payload CMS (`@nexload-sdk/seo/payload`)** stores `meta` fields, `publishedAt`/`contentUpdatedAt` timestamps, the `seo-settings` global, and automatic `redirects` rows.
2. **CMS HTTP endpoints** (owned by your app) expose route lookup (`/api/seo/route`), global settings (`/api/seo/settings`), and paginated sitemap sources (`/api/seo/sitemap/:source`) using `toSeoDocument` and `toRedirectKey` from `@nexload-sdk/seo`.
3. **Next.js App Router (`@nexload-sdk/seo/next`)** maps `seo-settings` with `toSeoSite` and renders `Metadata` + JSON-LD (`resolveSeo`), `sitemap.xml` (`createSitemap`), `robots.txt` (`createRobots`), and `308` redirects in `proxy.ts`.

## 1. Payload CMS configuration

Add to your existing Payload config: set `serverURL: process.env.CMS_PUBLIC_URL` so upload `url` values are absolute (otherwise relative upload URLs resolve against the storefront origin). Configure `@payloadcms/plugin-redirects` before `nexloadSeo`, require `alt` on uploads, enable database transactions on your adapter, and restrict `settingsAccess.update` to an explicit permission—any signed-in user must not change site-wide indexing. Anonymous readers only see published documents, including through Payload's built-in REST API. Only admins can create accounts or assign roles:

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
      versions: { drafts: { autosave: true } },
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
    redirectsPlugin({ collections: ["posts"] }),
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

Import `@nexload-sdk/seo/payload/admin.css` in your Payload admin stylesheet for bidirectional search preview styling. Slugs are stored decoded so the route lookup and sitemap agree.

## CMS endpoints (you own these)

This package ships no HTTP endpoints; your Payload CMS must expose `/api/seo/route`, `/api/seo/settings`, and `/api/seo/sitemap/:source` as public JSON (for example from `src/modules/seo/seo.endpoint.ts`). Payload's Local API defaults to `overrideAccess: true`, which would leak restricted documents, so every content read below passes `overrideAccess: false` with no user and filters draft collections to published documents (`draft: false` and `_status: { equals: "published" }`). Denied reads in the route endpoint pass `disableErrors: true` so a null or empty result returns `{ kind: "missing" }`. In the sitemap endpoint, keep errors enabled because a failing source is isolated by `createSitemap`. Redirect rows may be read with `overrideAccess: true`, provided the redirect target is re-read with `overrideAccess: false` and verified published (otherwise return `{ kind: "missing" }`). Mapping happens on the CMS side so the endpoint owns the `path` rule and the Next.js app never calls `getPayload`. Run `payload generate:types` for typed documents.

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

## 3. Next.js App Router wiring

Always check `res.ok` and throw before parsing instead of passing an error body to `toSeoSite`, because failing open would re-enable indexing.

- **`proxy.ts`**: query `/api/seo/route?path=...` with `{ cache: "no-store" }`, and scope `export const config = { matcher: ["/blog/:path*"] };` to CMS-backed routes only. When `route.kind === "redirect"`, return `NextResponse.redirect(new URL(route.location, request.url), 308)` with `Cache-Control: no-store`.
- **`app/[...path]/page.tsx`**: call `getSeoRoute(path)` (fetching `/api/seo/route?path=...`) and `getSeoSettings()` (fetching `/api/seo/settings`) in `generateMetadata` and the page component. If `route.kind !== "page"`, return `{}` in `generateMetadata` and call `notFound()` in the page. Otherwise call `resolveSeo(route.page, toSeoSite(settings, { url }))` to produce `metadata` and `jsonLd`.
- **`app/sitemap.ts`**: export `export const dynamic = "force-dynamic";`, fetch `/api/seo/settings` and `/api/seo/sitemap/posts?page=...` with `cache: "no-store"`, and call `createSitemap({ site, sources: { posts: ... } })`. Consumers that cache must revalidate sitemap/robots on publish, unpublish and settings changes.
- **`app/robots.ts`**: export `export const dynamic = "force-dynamic";`, fetch `/api/seo/settings` with `cache: "no-store"`, and call `createRobots({ site })`.

See [`packages/seo/test/fixtures`](../../../packages/seo/test/fixtures) for the runnable CMS server and Next.js fixture used in HTTP integration tests.
