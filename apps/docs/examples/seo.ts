import { toSeoDocument, toSeoSite } from "@nexload-sdk/seo";
import { createRobots, resolveSeo } from "@nexload-sdk/seo/next";
import { nexloadSeo } from "@nexload-sdk/seo/payload";

const site = toSeoSite(null, { url: "https://example.com" });
const doc = toSeoDocument(
  { id: "1", title: "Hello", meta: { description: "Example page" } },
  { path: "/blog/hello" },
);

export const { metadata, jsonLd } = resolveSeo(doc, site);
export const robots = createRobots({ site });

export const seoPlugin = nexloadSeo({
  siteUrl: "https://example.com",
  settingsAccess: { update: () => true },
  collections: {
    posts: {
      path: (entry) => `/blog/${entry.slug ?? entry.id}`,
    },
  },
});
