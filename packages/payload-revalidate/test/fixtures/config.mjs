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
    fields: [{ name: "title", type: "text" }],
    hooks: revalidator.globalHooks("settings", {
      tags: () => ["settings"],
    }),
  };

  const config = await buildConfig({
    secret: "payload-revalidate-integration-secret-0000000000",
    typescript: { autoGenerate: false },
    db,
    localization: { locales: ["fa", "en"], defaultLocale: "fa" },
    collections: [products, articles, pages],
    globals: [settings],
    plugins,
  });

  return { config, revalidator, downRevalidator, seenByHooks };
}
