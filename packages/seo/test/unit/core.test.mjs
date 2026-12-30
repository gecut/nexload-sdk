import assert from "node:assert/strict";
import test from "node:test";
import { toSeoDocument, toSeoSite } from "../../dist/index.js";

test("toSeoSite fills defaults for an unsaved global", () => {
  assert.deepEqual(toSeoSite(null, { url: "https://shop.example/" }), {
    url: "https://shop.example",
    name: "",
    titleTemplate: "%s",
    organization: { name: "", sameAs: [] },
    indexing: true,
    verification: {},
    robots: { aiCrawlers: "search-only", disallow: [], rules: [] },
    sitemap: { disabledSources: [], excludePaths: [], images: true },
  });
});

test("toSeoSite maps a saved global", () => {
  const site = toSeoSite(
    {
      general: {
        siteName: "فروشگاه",
        titleTemplate: "%s | فروشگاه",
        indexing: false,
        defaultImage: { url: "/media/og.jpg", alt: "لوگو", width: 1200, height: 630 },
        verification: { google: "g1", bing: null },
      },
      organization: {
        name: "Shop",
        logo: { url: "/media/logo.png", alt: "" },
        sameAs: [{ url: "https://x.example/shop" }, { url: null }],
      },
      robots: {
        aiCrawlers: "block-all-ai",
        disallow: [{ path: "/cart" }],
        rules: [{ userAgent: "Bingbot", allow: [{ path: "/" }], disallow: null }],
      },
      sitemap: {
        disabledSources: ["posts"],
        excludePaths: [{ path: "/tmp" }],
        images: false,
      },
    },
    { url: "https://shop.example" },
  );

  assert.equal(site.name, "فروشگاه");
  assert.equal(site.indexing, false);
  assert.deepEqual(site.defaultImage, {
    url: "/media/og.jpg",
    alt: "لوگو",
    width: 1200,
    height: 630,
  });
  assert.deepEqual(site.verification, { google: "g1" });
  assert.deepEqual(site.organization, {
    name: "Shop",
    logoUrl: "/media/logo.png",
    sameAs: ["https://x.example/shop"],
  });
  assert.deepEqual(site.robots, {
    aiCrawlers: "block-all-ai",
    disallow: ["/cart"],
    rules: [{ userAgent: "Bingbot", allow: ["/"], disallow: [] }],
  });
  assert.deepEqual(site.sitemap, {
    disabledSources: ["posts"],
    excludePaths: ["/tmp"],
    images: false,
  });
});

test("toSeoSite ignores unpopulated uploads and rejects a bad origin", () => {
  assert.equal(
    toSeoSite({ general: { defaultImage: 7 } }, { url: "https://a.example" }).defaultImage,
    undefined,
  );
  assert.throws(() => toSeoSite(null, { url: "http://a.example" }), TypeError);
});

test("toSeoSite normalizes invalid titleTemplate and aiCrawlers", () => {
  const missingPlaceholder = toSeoSite(
    { general: { titleTemplate: "Shop" }, robots: { aiCrawlers: "invalid" } },
    { url: "https://a.example" },
  );
  assert.equal(missingPlaceholder.titleTemplate, "%s");
  assert.equal(missingPlaceholder.robots.aiCrawlers, "search-only");

  const duplicatePlaceholder = toSeoSite(
    { general: { titleTemplate: "%s - %s" } },
    { url: "https://a.example" },
  );
  assert.equal(duplicatePlaceholder.titleTemplate, "%s");
});

test("toSeoSite keeps the locale as given and leaves an empty one out", () => {
  const url = "https://a.example";

  assert.equal(toSeoSite(null, { url, locale: "fa-IR" }).locale, "fa-IR");
  assert.equal("locale" in toSeoSite(null, { url, locale: "" }), false);
  assert.equal("locale" in toSeoSite(null, { url }), false);
});

test("toSeoDocument projects meta, title and timestamps", () => {
  const doc = toSeoDocument(
    {
      id: 42,
      title: "کفش",
      publishedAt: "2026-01-01T00:00:00.000Z",
      contentUpdatedAt: null,
      meta: {
        title: null,
        description: "توضیح",
        image: { url: "/m.jpg", alt: "کفش" },
        canonicalUrl: "",
        noIndex: true,
        noFollow: null,
        noSnippet: false,
      },
    },
    {
      path: "/shop/kafsh",
      entity: { kind: "product", sku: "S1", images: [], inStock: true },
    },
  );

  assert.deepEqual(doc, {
    id: "42",
    path: "/shop/kafsh",
    title: "کفش",
    meta: {
      description: "توضیح",
      image: { url: "/m.jpg", alt: "کفش" },
      noIndex: true,
      noSnippet: false,
    },
    publishedAt: "2026-01-01T00:00:00.000Z",
    entity: { kind: "product", sku: "S1", images: [], inStock: true },
  });
});
