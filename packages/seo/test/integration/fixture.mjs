import { redirectsPlugin } from "@payloadcms/plugin-redirects";
import { buildConfig } from "payload";

import { nexloadSeo } from "../../dist/payload/index.js";

export async function createSeoFixtureConfig({
  db,
  logger: _logger,
  failRedirectWrites = false,
}) {
  const media = {
    slug: "media",
    upload: true,
    fields: [{ name: "alt", type: "text", required: true }],
  };

  const posts = {
    slug: "posts",
    versions: {
      drafts: {
        autosave: true,
      },
    },
    fields: [
      { name: "title", type: "text" },
      { name: "slug", type: "text" },
      { name: "content", type: "textarea" },
    ],
  };

  const pages = {
    slug: "pages",
    fields: [
      { name: "title", type: "text" },
      { name: "slug", type: "text" },
    ],
  };

  const users = {
    slug: "users",
    auth: true,
    fields: [
      {
        name: "roles",
        type: "select",
        hasMany: true,
        options: ["seo"],
      },
    ],
  };

  return buildConfig({
    secret: "nexload-seo-integration-secret-0000000000",
    db,
    collections: [media, posts, pages, users],
    plugins: [
      redirectsPlugin({
        collections: ["posts", "pages"],
        ...(failRedirectWrites
          ? {
              overrides: {
                hooks: {
                  beforeChange: [
                    () => {
                      throw new Error("Simulated redirect write failure");
                    },
                  ],
                },
              },
            }
          : {}),
      }),
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: {
          update: ({ req }) => Boolean(req.user?.roles?.includes("seo")),
        },
        collections: {
          posts: {
            freshness: ["title", "content"],
            path: (doc) => `/blog/${doc.slug}`,
          },
          pages: {
            path: (doc) => `/${doc.slug}`,
          },
        },
        uploadsCollection: "media",
        redirects: true,
        sitemapSources: ["posts", "pages"],
      }),
    ],
  });
}
