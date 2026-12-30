# `@nexload-sdk/seo` Integration Guide

End-to-end walkthrough of connecting Payload CMS and Next.js App Router using `@nexload-sdk/seo`. See the [package README](../../../packages/seo/README.md) for full API, presets, and limits.

## Architecture

1. **Payload CMS (`@nexload-sdk/seo/payload`)** stores `meta` fields, `publishedAt`/`contentUpdatedAt` timestamps, the `seo-settings` global, and automatic `redirects` rows.
2. **CMS HTTP endpoints** (owned by your app) expose route lookup (`/api/seo/route`), global settings (`/api/seo/settings`), and paginated sitemap sources (`/api/seo/sitemap/:source`) using `toSeoDocument` and `toRedirectKey` from `@nexload-sdk/seo`.
3. **Next.js App Router (`@nexload-sdk/seo/next`)** maps `seo-settings` with `toSeoSite` and renders `Metadata` (`resolveMetadata`) and JSON-LD (`resolveJsonLd`), `sitemap.xml` (`createSitemap`), `robots.txt` (`createRobots`), and `308` redirects and `404` answers in `proxy.ts`.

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

## 2. CMS endpoints (you own these)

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

## 3. Next.js App Router wiring

Copy the recipes of ["Web setup" in the package README](../../../packages/seo/README.md#web-setup). They work with Next.js 16 with and without `cacheComponents: true`.

- **`lib/seo.ts`**: reads the CMS with `"use cache"`, `cacheTag` and `cacheLife`. It checks `res.ok` and throws, so a failed read is never stored and an error body never reaches `toSeoSite`, where it would turn indexing on again. It reads `SITE_URL` in a function without `"use cache"`.
- **`app/blog/[slug]/page.tsx`**: `await connection()`, then `resolveMetadata` in `generateMetadata` and `resolveJsonLd` in a component inside `<Suspense>`.
- **`app/sitemap.ts` and `app/robots.ts`**: `await connection()`, then `createSitemap` and `createRobots`. Do not export `dynamic`: `next build` refuses it with `cacheComponents: true`.
- **`proxy.ts`**: asks `/api/seo/route?path=...` without a cache. A redirect answers 308 with `Cache-Control: no-store`, and an unknown address gets the not-found page with the status 404. If the lookup fails, it logs one `warn` and lets the page answer. The matcher holds only the addresses that the CMS answers, such as `/blog/:slug`.

`connection()` moves the read to the request. So `next build` needs neither `CMS_URL` nor `SITE_URL`, and an image that is built once serves the site URL of the server that runs it.

A sitemap source that fails makes the whole sitemap fail, so that Next.js never stores a partial one. `onSourceError: "skip"` returns the other sources instead; use it only for a sitemap that is not cached.

After a change in the CMS, revalidate the tags of ["Cache ownership"](../../../packages/seo/README.md#cache-ownership).

## 4. Documents and redirects that are older than the plugin

- Published documents from before the plugin have no `publishedAt` until their next public save. The [script in "Public dates"](../../../packages/seo/README.md#documents-older-than-the-plugin) fills it.
- `redirects: true` adds the field `seoAutomatic` to the `redirects` collection. On SQL, create and run a migration before you start the new CMS.
- To upgrade from version 1, follow the [migration](../../../skills/seo/references/migration-v1-v2.md).

See [`packages/seo/test/fixtures`](../../../packages/seo/test/fixtures) for the CMS server and the Next.js app of the HTTP tests.
