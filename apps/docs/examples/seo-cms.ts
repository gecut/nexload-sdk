// src/modules/seo/seo.endpoint.ts
import { toRedirectKey, toSeoDocument } from "@nexload-sdk/seo";
import { nexloadSeo } from "@nexload-sdk/seo/payload";
import type { Access, CollectionConfig, Endpoint, FieldAccess, PayloadRequest } from "payload";

const hasRole = (req: PayloadRequest, role: "admin" | "seo") =>
  Array.isArray(req.user?.roles) && (req.user.roles as string[]).includes(role);
const isAdmin: Access = ({ req }) => hasRole(req, "admin");
const isAdminField: FieldAccess = ({ req }) => hasRole(req, "admin");
const isAdminOrSelf: Access = ({ req }) =>
  hasRole(req, "admin") || (req.user ? { id: { equals: req.user.id } } : false);

export const usersCollection: CollectionConfig = {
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
};

export const postsCollection: CollectionConfig = {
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
};

export const seoCmsPlugin = nexloadSeo({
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
});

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
