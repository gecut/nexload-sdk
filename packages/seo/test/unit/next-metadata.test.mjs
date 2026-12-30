import assert from "node:assert/strict";
import test from "node:test";
import { toSeoDocument, toSeoSite } from "../../dist/index.js";
import { resolveMetadata, resolveSeo } from "../../dist/next/index.js";

const site = toSeoSite(
  {
    general: {
      siteName: "Shop",
      titleTemplate: "%s | Shop",
      verification: { google: "g", bing: "b", yandex: "y" },
    },
  },
  { url: "https://shop.example" },
);

const doc = toSeoDocument(
  {
    id: 1,
    title: "کفش",
    meta: {
      description: "d",
      image: { url: "/m.jpg", alt: "a", width: 10, height: 20 },
    },
  },
  { path: "/shop/کفش" },
);

test("applies the title template once as an absolute title", () => {
  const { metadata, jsonLd } = resolveSeo(doc, site);

  assert.equal(typeof jsonLd, "string");
  assert.deepEqual(metadata.title, { absolute: "کفش | Shop" });

  const withMetaTitle = resolveSeo(
    { ...doc, meta: { ...doc.meta, title: "Meta" } },
    site,
  );

  assert.deepEqual(withMetaTitle.metadata.title, { absolute: "Meta | Shop" });
});

test("emits one encoded canonical", () => {
  const expected = "https://shop.example/shop/%DA%A9%D9%81%D8%B4";
  const { metadata } = resolveSeo(doc, site);

  assert.equal(metadata.alternates?.canonical, expected);
  assert.equal(metadata.metadataBase?.href, "https://shop.example/");

  const alreadyEncoded = resolveSeo(
    { ...doc, path: "/shop/%DA%A9%D9%81%D8%B4" },
    site,
  );

  assert.equal(alreadyEncoded.metadata.alternates?.canonical, expected);
});

test("robots decision", () => {
  assert.deepEqual(resolveSeo(doc, site).metadata.robots, {
    index: true,
    follow: true,
    "max-image-preview": "large",
  });
  assert.equal("nosnippet" in resolveSeo(doc, site).metadata.robots, false);

  assert.deepEqual(
    resolveSeo({ ...doc, meta: { ...doc.meta, noIndex: true } }, site).metadata.robots,
    {
      index: false,
      follow: true,
      "max-image-preview": "large",
    },
  );

  assert.deepEqual(
    resolveSeo({ ...doc, meta: { ...doc.meta, noFollow: true } }, site).metadata.robots,
    {
      index: true,
      follow: false,
      "max-image-preview": "large",
    },
  );

  assert.deepEqual(
    resolveSeo({ ...doc, meta: { ...doc.meta, noSnippet: true } }, site).metadata.robots,
    {
      index: true,
      follow: true,
      "max-image-preview": "large",
      nosnippet: true,
    },
  );

  assert.deepEqual(
    resolveSeo(doc, { ...site, indexing: false }).metadata.robots,
    {
      index: false,
      follow: true,
      "max-image-preview": "large",
    },
  );
});

test("open graph and twitter reuse the same fields", () => {
  const { metadata } = resolveSeo(doc, site);

  assert.equal(metadata.openGraph?.title?.absolute, "کفش | Shop");
  assert.equal(metadata.openGraph?.description, "d");
  assert.equal(
    metadata.openGraph?.url,
    "https://shop.example/shop/%DA%A9%D9%81%D8%B4",
  );
  assert.equal(metadata.openGraph?.type, "website");
  assert.deepEqual(metadata.openGraph?.images?.[0], {
    url: "https://shop.example/m.jpg",
    alt: "a",
    width: 10,
    height: 20,
  });
  assert.equal(metadata.twitter?.card, "summary_large_image");
  assert.equal(metadata.twitter?.title?.absolute, "کفش | Shop");
  assert.equal(metadata.twitter?.description, "d");
  assert.deepEqual(metadata.twitter?.images, ["https://shop.example/m.jpg"]);

  const articleDoc = {
    ...doc,
    publishedAt: "2026-01-01T00:00:00.000Z",
    contentUpdatedAt: "2026-01-02T00:00:00.000Z",
    entity: { kind: "article", author: { id: "a1", name: "Author" } },
  };
  const articleMeta = resolveSeo(articleDoc, site).metadata;

  assert.equal(articleMeta.openGraph?.type, "article");
  assert.equal(articleMeta.openGraph?.publishedTime, "2026-01-01T00:00:00.000Z");
  assert.equal(articleMeta.openGraph?.modifiedTime, "2026-01-02T00:00:00.000Z");

  const articleFallbackMod = resolveSeo(
    { ...articleDoc, contentUpdatedAt: undefined },
    site,
  ).metadata;

  assert.equal(
    articleFallbackMod.openGraph?.modifiedTime,
    "2026-01-01T00:00:00.000Z",
  );

  const noImageMeta = resolveSeo(
    { ...doc, meta: { description: "d" } },
    site,
  ).metadata;

  assert.equal(noImageMeta.twitter?.card, "summary");
  assert.equal("images" in noImageMeta.twitter, false);
  assert.equal("images" in noImageMeta.openGraph, false);
});

test("falls back to the site default image", () => {
  const siteWithDefault = toSeoSite(
    {
      general: {
        siteName: "Shop",
        titleTemplate: "%s | Shop",
        defaultImage: { url: "/default.jpg", alt: "default", width: 1200, height: 630 },
      },
    },
    { url: "https://shop.example" },
  );
  const noDocImage = { ...doc, meta: { description: "d" } };
  const { metadata } = resolveSeo(noDocImage, siteWithDefault);

  assert.deepEqual(metadata.openGraph?.images?.[0], {
    url: "https://shop.example/default.jpg",
    alt: "default",
    width: 1200,
    height: 630,
  });
  assert.equal(metadata.twitter?.card, "summary_large_image");
  assert.deepEqual(metadata.twitter?.images, ["https://shop.example/default.jpg"]);
});

test("verification", () => {
  assert.deepEqual(resolveSeo(doc, site).metadata.verification, {
    google: "g",
    yandex: "y",
    other: { "msvalidate.01": "b" },
  });

  const siteNoVerification = toSeoSite(
    { general: { siteName: "Shop" } },
    { url: "https://shop.example" },
  );
  const { metadata } = resolveSeo(doc, siteNoVerification);

  assert.equal("verification" in metadata, false);
});

test("omits malformed optional images instead of throwing", () => {
  const badImageDoc = {
    ...doc,
    meta: {
      ...doc.meta,
      image: { url: "https://", alt: "bad" },
    },
  };
  const { metadata } = resolveSeo(badImageDoc, site);

  assert.equal("images" in metadata.openGraph, false);
  assert.equal(metadata.twitter?.card, "summary");
  assert.equal("images" in metadata.twitter, false);
});

test("falls back to page URL when canonicalUrl is invalid", () => {
  const invalidCanonicalDoc = {
    ...doc,
    meta: {
      ...doc.meta,
      canonicalUrl: "https://",
    },
  };
  const { metadata } = resolveSeo(invalidCanonicalDoc, site);

  assert.equal(metadata.alternates?.canonical, "https://shop.example/shop/%DA%A9%D9%81%D8%B4");
});

test("keeps the host of a protocol-relative image", () => {
  const { metadata } = resolveSeo(
    { ...doc, meta: { image: { url: "//cdn.example/a.jpg", alt: "a" } } },
    site,
  );

  assert.equal(metadata.openGraph?.images?.[0]?.url, "https://cdn.example/a.jpg");
  assert.deepEqual(metadata.twitter?.images, ["https://cdn.example/a.jpg"]);
});

test("falls back to the site default image when the document image is malformed", () => {
  const siteWithDefault = {
    ...site,
    defaultImage: { url: "/default.jpg", alt: "default", width: 1200, height: 630 },
  };
  const { metadata } = resolveSeo(
    { ...doc, meta: { image: { url: "https://", alt: "bad", width: 1, height: 1 } } },
    siteWithDefault,
  );

  assert.deepEqual(metadata.openGraph?.images, [
    { url: "https://shop.example/default.jpg", alt: "default", width: 1200, height: 630 },
  ]);
  assert.equal(metadata.twitter?.card, "summary_large_image");
  assert.deepEqual(metadata.twitter?.images, ["https://shop.example/default.jpg"]);
});

test("a canonical with a redundant trailing slash gives the page's own URL", () => {
  const { metadata } = resolveSeo(
    { ...doc, path: "/a", meta: { canonicalUrl: "/a/" } },
    site,
  );

  assert.equal(metadata.alternates?.canonical, "https://shop.example/a");
  assert.equal(metadata.openGraph?.url, "https://shop.example/a");
});

test("writes the locale of the site in the form of Open Graph", () => {
  const article = { ...doc, entity: { kind: "article", author: { id: "a1", name: "Author" } } };

  for (const [locale, expected] of [
    ["fa_IR", "fa_IR"],
    ["fa-IR", "fa_IR"],
    ["fa", "fa"],
  ]) {
    assert.equal(resolveMetadata(doc, { ...site, locale }).openGraph?.locale, expected);
    assert.equal(resolveMetadata(article, { ...site, locale }).openGraph?.locale, expected);
  }

  assert.equal("locale" in resolveMetadata(doc, site).openGraph, false);
});
