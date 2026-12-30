import { toSeoDocument, toSeoSite } from "@nexload-sdk/seo";
import {
  createRobots,
  createSitemap,
  resolveJsonLd,
  resolveMetadata,
  resolveSeo,
} from "@nexload-sdk/seo/next";
import { nexloadSeo } from "@nexload-sdk/seo/payload";

const site = toSeoSite(null, { url: "https://example.com", locale: "fa_IR" });
const doc = toSeoDocument(
  { id: "1", title: "Hello", meta: { description: "Example page" } },
  { path: "/blog/hello" },
);
const product = toSeoDocument(
  { id: "2", title: "Shoe X" },
  {
    path: "/shop/shoe-x",
    entity: {
      kind: "product",
      sku: "X",
      images: ["/shoe-x.jpg"],
      inStock: true,
      price: { amount: 1_500_000, unit: "IRT" },
      brand: { name: "Acme" },
      gtin: "04006381333931",
      mpn: "X-1",
      color: ["black", "white"],
      material: "leather",
      size: ["42", "43"],
      additionalProperty: [{ name: "season", value: "winter" }],
      aggregateRating: { value: 4.5, count: 12 },
    },
  },
);

export const { metadata, jsonLd } = resolveSeo(doc, site);
export const productMetadata = resolveMetadata(product, site);
export const productJsonLd = resolveJsonLd(product, site);
export const robots = createRobots({ site, sitemaps: ["/sitemap.xml", "/shop/sitemap.xml"] });

// A failed source fails the sitemap. "skip" is only for a sitemap that is not cached.
export const sitemap = createSitemap({
  site,
  sources: { products: async () => ({ docs: [product], hasNextPage: false }) },
  onSourceError: "throw",
});

export const seoPlugin = nexloadSeo({
  siteUrl: "https://example.com",
  settingsAccess: { update: () => true },
  collections: {
    posts: {
      path: (entry) => `/blog/${entry.slug ?? entry.id}`,
    },
  },
});
