import { buildConfig } from "payload";

import { createRevalidator } from "../../dist/index.js";

export async function createFixtureConfig({
  db,
  url,
  downUrl = "http://127.0.0.1:1",
  logger,
  plugins = [],
}) {
  const revalidator = createRevalidator({
    url,
    secret: "payload-revalidate-integration-secret-0000000000",
    logger,
  });

  const downRevalidator = createRevalidator({
    url: downUrl,
    retries: 0,
    retryForMs: 0,
    timeoutMs: 200,
    logger,
  });

  const products = {
    slug: "products",
    versions: {
      drafts: {
        autosave: true,
      },
    },
    trash: true,
    fields: [
      { name: "title", type: "text" },
      { name: "slug", type: "text" },
    ],
    hooks: revalidator.hooks("products", {
      tags: ({ doc }) => [`p:${doc.slug}`],
    }),
  };

  // What the hooks before and after ours see of the request, the last ones of each.
  const seenByHooks = {};
  const recordRequest = (name) => ({ doc, req }) => {
    seenByHooks[name] = {
      context: req.context,
      depth: req.query.depth,
      fallbackLocale: req.fallbackLocale,
      locale: req.locale,
    };

    return doc;
  };

  const articleHooks = revalidator.hooks("articles", {
    tags: ({ doc }) => [`a:${doc.slug}`],
  });

  const articles = {
    slug: "articles",
    versions: {
      drafts: true,
    },
    fields: [{ name: "slug", type: "text", localized: true }],
    hooks: {
      ...articleHooks,
      afterChange: [
        recordRequest("before"),
        ...articleHooks.afterChange,
        recordRequest("after"),
      ],
    },
  };

  // The tags hold only the ID, as the README advises for a localized slug.
  const guides = {
    slug: "guides",
    versions: { drafts: true },
    fields: [
      { name: "title", type: "text" },
      { name: "slug", type: "text", localized: true },
    ],
    hooks: revalidator.hooks("guides", {
      tags: ({ doc, locales }) => [
        "guides",
        ...locales.map((locale) => `g:${locale}:${doc.id}`),
      ],
    }),
  };

  const flags = {
    slug: "flags",
    versions: { drafts: true },
    forceSelect: { _status: true, isActive: true, slug: true, updatedAt: true },
    fields: [
      { name: "title", type: "text" },
      { name: "slug", type: "text" },
      { name: "isActive", type: "checkbox" },
    ],
    hooks: revalidator.hooks("flags", {
      isPublic: (doc) => doc.deletedAt == null && doc.isActive === true,
      tags: ({ doc }) => [`f:${doc.slug}`],
    }),
  };

  const few = {
    slug: "few",
    versions: { drafts: true, maxPerDoc: 3 },
    fields: [{ name: "slug", type: "text" }],
    hooks: revalidator.hooks("few", {
      tags: ({ doc }) => [`few:${doc.slug}`],
    }),
  };

  const cats = {
    slug: "cats",
    fields: [{ name: "title", type: "text" }],
  };

  const items = {
    slug: "items",
    fields: [
      { name: "slug", type: "text" },
      { name: "cat", type: "relationship", relationTo: "cats" },
    ],
    hooks: revalidator.hooks("items", {
      // The new document has the category at the depth of the caller, the previous one has its ID.
      tags: ({ doc: { slug, cat } }) => [
        `item:${slug}`,
        `cat:${typeof cat === "object" ? cat?.id : cat}`,
      ],
    }),
  };

  const pages = {
    slug: "pages",
    fields: [{ name: "slug", type: "text" }],
    hooks: downRevalidator.hooks("pages", {
      tags: ({ doc }) => [`page:${doc.slug}`],
    }),
  };

  const settings = {
    slug: "settings",
    versions: {
      drafts: true,
    },
    fields: [
      { name: "title", type: "text" },
      { name: "home", type: "text", localized: true },
    ],
    hooks: revalidator.globalHooks("settings", {
      tags: ({ doc }) => ["settings", ...(doc.home ? [`home:${doc.home}`] : [])],
    }),
  };

  const config = await buildConfig({
    secret: "payload-revalidate-integration-secret-0000000000",
    typescript: { autoGenerate: false },
    db,
    localization: { locales: ["fa", "en"], defaultLocale: "fa" },
    collections: [products, articles, guides, flags, few, cats, items, pages],
    globals: [settings],
    plugins,
  });

  return { config, revalidator, downRevalidator, seenByHooks };
}
