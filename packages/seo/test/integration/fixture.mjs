import { setImmediate } from "node:timers/promises";

import { redirectsPlugin } from "@payloadcms/plugin-redirects";
import { buildConfig } from "payload";

import { nexloadSeo } from "../../dist/payload/index.js";

function slugify(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Call this before a boot. The schema push prints a spinner whose first characters are not ASCII. When the test runner
 * reads them in one piece with a test result, it takes them for the next result and fails the file. A plain line
 * between them prevents that. The runner sends a result before the next immediate, so the line comes after it.
 */
export async function separateBootOutput() {
  await setImmediate();
  process.stdout.write("Booting the SEO fixture\n");
}

export async function createSeoFixtureConfig({
  db,
  logger: _logger,
  failRedirectWrites = false,
}) {
  const media = {
    slug: "media",
    upload: true,
    access: { read: () => true },
    fields: [{ name: "alt", type: "text", required: true }],
  };

  const posts = {
    slug: "posts",
    access: { read: () => true },
    versions: {
      drafts: {
        autosave: true,
      },
    },
    fields: [
      { name: "title", type: "text" },
      { name: "slug", type: "text" },
      { name: "content", type: "textarea", maxLength: 500_000 },
      {
        name: "code",
        type: "text",
        // A draft skips the validation but not the hook, so each value refuses its own kind of write.
        validate: (value) => (value === "bad" ? "This code is not valid" : true),
        hooks: {
          beforeChange: [
            ({ value }) => {
              if (value === "refused") {
                throw new Error("Simulated field hook failure");
              }
              return value;
            },
          ],
        },
      },
    ],
  };

  const pages = {
    slug: "pages",
    access: { read: () => true },
    trash: true,
    fields: [
      { name: "title", type: "text" },
      {
        name: "slug",
        type: "text",
        hooks: {
          afterRead: [
            ({ value }) => (typeof value === "string" ? value.toUpperCase() : value),
          ],
        },
      },
    ],
  };

  const articles = {
    slug: "articles",
    access: { read: () => true },
    versions: {
      drafts: true,
    },
    fields: [
      { name: "title", type: "text" },
      {
        name: "slug",
        type: "text",
        hooks: {
          beforeChange: [
            async ({ siblingData, value }) => {
              await new Promise((r) => setTimeout(r, 20));
              return typeof siblingData?.title === "string" ? slugify(siblingData.title) : value;
            },
          ],
        },
      },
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

  await separateBootOutput();

  return buildConfig({
    secret: "nexload-seo-integration-secret-0000000000",
    typescript: { autoGenerate: false },
    db,
    collections: [media, posts, pages, articles, users],
    plugins: [
      redirectsPlugin({
        collections: ["posts", "pages", "articles"],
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
            freshness: ["slug"],
            path: (doc) => `/${doc.slug}`,
          },
          articles: {
            freshness: ["slug"],
            path: (doc) => `/articles/${doc.slug}`,
          },
        },
        uploadsCollection: "media",
        redirects: true,
        sitemapSources: ["posts", "pages"],
      }),
    ],
  });
}

/** One collection with drafts and no redirects. `path` is the path callback of the collection. */
export async function createNoRedirectsConfig({ db, path }) {
  await separateBootOutput();

  return buildConfig({
    secret: "nexload-seo-integration-secret-0000000000",
    typescript: { autoGenerate: false },
    db,
    collections: [
      {
        slug: "posts",
        versions: { drafts: true },
        fields: [
          { name: "title", type: "text" },
          { name: "slug", type: "text" },
        ],
      },
    ],
    plugins: [
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: { update: () => true },
        redirects: false,
        collections: { posts: { path } },
      }),
    ],
  });
}
