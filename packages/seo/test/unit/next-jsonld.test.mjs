import assert from "node:assert/strict";
import test from "node:test";
import { captureLogs, createTestLogger } from "@nexload-sdk/logger/testing";
import { toSeoDocument, toSeoSite } from "../../dist/index.js";
import { resolveJsonLd, resolveMetadata, resolveSeo } from "../../dist/next/index.js";

const site = toSeoSite(
  {
    general: {
      siteName: "Shop",
      titleTemplate: "%s | Shop",
    },
    organization: {
      name: "Shop Org",
      logo: { url: "/logo.png", alt: "Logo" },
      sameAs: [{ url: "https://instagram.com/shop" }],
    },
  },
  { url: "https://shop.example" },
);

function nodeOf(jsonLd, type) {
  return JSON.parse(jsonLd)["@graph"].find((node) => node["@type"] === type);
}

function productDoc(entity, source = {}) {
  return toSeoDocument(
    { id: "p-1", title: "Shoe X", ...source },
    {
      path: "/shop/shoe-x",
      entity: { kind: "product", sku: "SKU-1", images: [], inStock: true, ...entity },
    },
  );
}

test("escapes script-breaking characters", () => {
  const doc = toSeoDocument(
    {
      id: 1,
      title: "</script><script>alert(1)</script> & \u2028\u2029",
    },
    {
      path: "/post",
      entity: { kind: "article", author: { id: "1", name: "Author" } },
    },
  );

  const { jsonLd } = resolveSeo(doc, site);

  assert.equal(typeof jsonLd, "string");
  assert.equal(jsonLd.includes("</script>"), false);
  assert.equal(jsonLd.includes("\\u003c/script\\u003e"), true);
  assert.equal(jsonLd.includes("\\u0026"), true);
  assert.equal(jsonLd.includes("\\u2028"), true);
  assert.equal(jsonLd.includes("\\u2029"), true);

  const parsed = JSON.parse(jsonLd);
  const org = parsed["@graph"].find((node) => node["@type"] === "Organization");

  assert.ok(org);
  assert.equal(org["@id"], "https://shop.example/#organization");
  assert.equal(org.name, "Shop Org");
  assert.equal(org.url, "https://shop.example");
  assert.equal(org.logo, "https://shop.example/logo.png");
  assert.deepEqual(org.sameAs, ["https://instagram.com/shop"]);
});

test("converts IRT to an IRR Offer", () => {
  const doc = toSeoDocument(
    {
      id: 2,
      title: "کفش",
      meta: { description: "Good shoes" },
    },
    {
      path: "/shop/کفش",
      entity: {
        kind: "product",
        sku: "SKU-1",
        images: ["/img/1.jpg"],
        price: { amount: 12500, unit: "IRT" },
        inStock: true,
      },
    },
  );

  const { jsonLd } = resolveSeo(doc, site);
  assert.equal(typeof jsonLd, "string");

  const parsed = JSON.parse(jsonLd);
  const product = parsed["@graph"].find((node) => node["@type"] === "Product");

  assert.ok(product);
  assert.equal(product["@id"], "https://shop.example/shop/%DA%A9%D9%81%D8%B4#product");
  assert.equal(product.name, "کفش");
  assert.equal(product.sku, "SKU-1");
  assert.equal(product.description, "Good shoes");
  assert.deepEqual(product.image, ["https://shop.example/img/1.jpg"]);
  assert.deepEqual(product.offers, {
    "@type": "Offer",
    price: "125000",
    priceCurrency: "IRR",
    availability: "https://schema.org/InStock",
    url: "https://shop.example/shop/%DA%A9%D9%81%D8%B4",
  });

  const freeDoc = {
    ...doc,
    entity: {
      ...doc.entity,
      price: { amount: 0, unit: "IRT" },
      inStock: false,
    },
  };
  const freeParsed = JSON.parse(resolveSeo(freeDoc, site).jsonLd);
  const freeProduct = freeParsed["@graph"].find((node) => node["@type"] === "Product");

  assert.equal(freeProduct.offers.price, "0");
  assert.equal(freeProduct.offers.availability, "https://schema.org/OutOfStock");
});

test("skips an invalid Offer and logs once", () => {
  const doc = toSeoDocument(
    { id: "p-invalid", title: "Invalid Price Product" },
    {
      path: "/shop/invalid",
      entity: {
        kind: "product",
        sku: "SKU-BAD",
        images: [],
        price: { amount: 1.5, unit: "IRT" },
        inStock: true,
      },
    },
  );

  const testLog = createTestLogger();
  const { jsonLd } = resolveSeo(doc, site, { logger: testLog.logger });

  assert.equal(typeof jsonLd, "string");
  const parsed = JSON.parse(jsonLd);
  const product = parsed["@graph"].find((node) => node["@type"] === "Product");

  assert.ok(product);
  assert.equal("offers" in product, false);

  const offerLogs = testLog.entries.filter((entry) => entry.event === "seo.schema.offer_skipped");
  assert.equal(offerLogs.length, 1);
  assert.equal(offerLogs[0].documentId, "p-invalid");

  const negativeLog = createTestLogger();
  const negativeDoc = {
    ...doc,
    entity: {
      ...doc.entity,
      price: { amount: -10, unit: "IRR" },
    },
  };
  const negativeResult = resolveSeo(negativeDoc, site, { logger: negativeLog.logger });
  const negativeProduct = JSON.parse(negativeResult.jsonLd)["@graph"].find(
    (node) => node["@type"] === "Product",
  );

  assert.equal("offers" in negativeProduct, false);
  assert.equal(
    negativeLog.entries.filter((entry) => entry.event === "seo.schema.offer_skipped").length,
    1,
  );
});

test("links article author and publisher by @id", () => {
  const doc = toSeoDocument(
    {
      id: 10,
      title: "News",
      publishedAt: "2026-01-01T00:00:00.000Z",
      contentUpdatedAt: "2026-02-01T00:00:00.000Z",
      meta: {
        title: "Meta News",
        image: { url: "/cover.jpg", alt: "Cover" },
      },
    },
    {
      path: "/blog/news",
      entity: {
        kind: "article",
        author: { id: "author 1", name: "Sara" },
      },
    },
  );

  const { jsonLd } = resolveSeo(doc, site);
  assert.equal(typeof jsonLd, "string");

  const graph = JSON.parse(jsonLd)["@graph"];
  const org = graph.find((node) => node["@type"] === "Organization");
  const website = graph.find((node) => node["@type"] === "WebSite");
  const person = graph.find((node) => node["@type"] === "Person");
  const article = graph.find((node) => node["@type"] === "Article");

  assert.ok(org);
  assert.ok(website);
  assert.ok(person);
  assert.ok(article);

  assert.deepEqual(website.publisher, { "@id": org["@id"] });
  assert.equal(person["@id"], "https://shop.example/#/person/author%201");
  assert.equal(person.name, "Sara");
  assert.equal(article["@id"], "https://shop.example/blog/news#article");
  assert.equal(article.headline, "Meta News");
  assert.equal(article.url, "https://shop.example/blog/news");
  assert.equal(article.mainEntityOfPage, "https://shop.example/blog/news");
  assert.equal(article.datePublished, "2026-01-01T00:00:00.000Z");
  assert.equal(article.dateModified, "2026-02-01T00:00:00.000Z");
  assert.equal(article.image, "https://shop.example/cover.jpg");
  assert.deepEqual(article.author, { "@id": person["@id"] });
  assert.deepEqual(article.publisher, { "@id": org["@id"] });
});

test("returns null for noindex, site noindex and canonicalized pages", () => {
  const doc = toSeoDocument({ id: 3, title: "Page" }, { path: "/page" });

  assert.equal(resolveSeo({ ...doc, meta: { ...doc.meta, noIndex: true } }, site).jsonLd, null);
  assert.equal(resolveSeo(doc, { ...site, indexing: false }).jsonLd, null);
  assert.equal(
    resolveSeo({ ...doc, meta: { ...doc.meta, canonicalUrl: "/other" } }, site).jsonLd,
    null,
  );
});

test("emits breadcrumbs with absolute encoded items", () => {
  const doc = toSeoDocument(
    { id: 4, title: "کفش" },
    {
      path: "/shop/کفش",
      breadcrumbs: [
        { name: "Home", path: "/" },
        { name: "Shop", path: "/shop" },
        { name: "کفش", path: "/shop/کفش" },
      ],
    },
  );

  const { jsonLd } = resolveSeo(doc, site);
  assert.equal(typeof jsonLd, "string");

  const graph = JSON.parse(jsonLd)["@graph"];
  const breadcrumb = graph.find((node) => node["@type"] === "BreadcrumbList");

  assert.ok(breadcrumb);
  assert.equal(breadcrumb["@id"], "https://shop.example/shop/%DA%A9%D9%81%D8%B4#breadcrumb");
  assert.deepEqual(breadcrumb.itemListElement, [
    { "@type": "ListItem", position: 1, name: "Home", item: "https://shop.example/" },
    { "@type": "ListItem", position: 2, name: "Shop", item: "https://shop.example/shop" },
    {
      "@type": "ListItem",
      position: 3,
      name: "کفش",
      item: "https://shop.example/shop/%DA%A9%D9%81%D8%B4",
    },
  ]);
});

test("drops malformed breadcrumb items instead of throwing", () => {
  const doc = toSeoDocument(
    { id: 5, title: "Bag" },
    {
      path: "/shop/bag",
      breadcrumbs: [
        { name: "Home", path: "/" },
        { name: "Broken", path: "https://" },
        { name: "Bag", path: "/shop/bag" },
      ],
    },
  );

  const { jsonLd } = resolveSeo(doc, site);
  const breadcrumb = JSON.parse(jsonLd)["@graph"].find((node) => node["@type"] === "BreadcrumbList");

  assert.deepEqual(breadcrumb.itemListElement, [
    { "@type": "ListItem", position: 1, name: "Home", item: "https://shop.example/" },
    { "@type": "ListItem", position: 2, name: "Bag", item: "https://shop.example/shop/bag" },
  ]);
});

test("keeps JSON-LD for a canonical with a redundant trailing slash", () => {
  const doc = toSeoDocument(
    { id: 6, title: "Page", meta: { canonicalUrl: "/a/" } },
    {
      path: "/a",
      entity: { kind: "article", author: { id: "1", name: "Author" } },
    },
  );
  const { jsonLd } = resolveSeo(doc, site);

  assert.notEqual(jsonLd, null);
  const article = JSON.parse(jsonLd)["@graph"].find((node) => node["@type"] === "Article");
  assert.equal(article.url, "https://shop.example/a");
});

test("keeps the host of a protocol-relative logo, article image and product image", () => {
  const image = "//cdn.example/a.jpg";
  const expected = "https://cdn.example/a.jpg";
  const cdnSite = { ...site, organization: { ...site.organization, logoUrl: image } };
  const article = toSeoDocument(
    { id: 7, title: "News", meta: { image: { url: image, alt: "a" } } },
    { path: "/news", entity: { kind: "article", author: { id: "1", name: "Author" } } },
  );
  const product = toSeoDocument(
    { id: 8, title: "Bag" },
    {
      path: "/bag",
      entity: { kind: "product", sku: "S", images: [image], inStock: true },
    },
  );

  const articleLd = resolveJsonLd(article, cdnSite);

  assert.equal(nodeOf(articleLd, "Organization").logo, expected);
  assert.equal(nodeOf(articleLd, "Article").image, expected);
  assert.deepEqual(nodeOf(resolveJsonLd(product, cdnSite), "Product").image, [expected]);
});

test("a title of only spaces does not name a product", () => {
  const doc = productDoc({}, { title: "  ", meta: { title: "Shoe X" } });

  assert.equal(nodeOf(resolveJsonLd(doc, site), "Product").name, "Shoe X");
});

test("a breadcrumb has the spelling of the canonical of its page", () => {
  const doc = toSeoDocument(
    { id: 9, title: "Page" },
    {
      path: "/a,b",
      breadcrumbs: [
        { name: "Other", path: "https://other.example/x%2Cy" },
        { name: "Path", path: "/a%2Cb" },
        { name: "URL", path: "https://shop.example/a%2Cb" },
      ],
    },
  );

  assert.deepEqual(
    nodeOf(resolveJsonLd(doc, site), "BreadcrumbList").itemListElement.map((entry) => entry.item),
    ["https://other.example/x%2Cy", "https://shop.example/a,b", "https://shop.example/a,b"],
  );
});

test("a product with only the required fields has no other key", () => {
  assert.deepEqual(nodeOf(resolveJsonLd(productDoc({}), site), "Product"), {
    "@type": "Product",
    "@id": "https://shop.example/shop/shoe-x#product",
    name: "Shoe X",
    sku: "SKU-1",
    url: "https://shop.example/shop/shoe-x",
  });
});

test("a product carries brand, identifiers, attributes and rating", () => {
  const jsonLd = resolveJsonLd(
    productDoc({
      brand: { name: "Acme </script>" },
      gtin: "04006381333931",
      mpn: "X-1",
      color: ["black", "white"],
      material: "leather",
      size: "42",
      additionalProperty: [{ name: "season", value: "winter" }],
      aggregateRating: { value: 4.5, count: 12 },
    }),
    site,
  );
  const product = nodeOf(jsonLd, "Product");

  assert.equal(jsonLd.includes("</script>"), false);
  assert.deepEqual(product.brand, { "@type": "Brand", name: "Acme </script>" });
  assert.equal(product.gtin, "04006381333931");
  assert.equal(product.mpn, "X-1");
  assert.deepEqual(product.color, ["black", "white"]);
  assert.equal(product.material, "leather");
  assert.equal(product.size, "42");
  assert.deepEqual(product.additionalProperty, [
    { "@type": "PropertyValue", name: "season", value: "winter" },
  ]);
  assert.deepEqual(product.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: 4.5,
    ratingCount: 12,
  });
});

test("leaves out product fields without content", () => {
  const empty = nodeOf(
    resolveJsonLd(
      productDoc({
        brand: { name: "" },
        gtin: "",
        mpn: " ",
        color: [],
        material: ["", " "],
        size: "",
        additionalProperty: [
          { name: "", value: "winter" },
          { name: "season", value: "" },
        ],
      }),
      site,
    ),
    "Product",
  );
  const partial = nodeOf(
    resolveJsonLd(
      productDoc({
        color: ["", "black"],
        additionalProperty: [
          { name: "", value: "winter" },
          { name: "sole", value: "rubber" },
        ],
      }),
      site,
    ),
    "Product",
  );

  assert.deepEqual(Object.keys(empty), ["@type", "@id", "name", "sku", "url"]);
  assert.deepEqual(partial.color, ["black"]);
  assert.deepEqual(partial.additionalProperty, [
    { "@type": "PropertyValue", name: "sole", value: "rubber" },
  ]);
});

test("a rating on another scale names its best value", () => {
  const product = nodeOf(
    resolveJsonLd(productDoc({ aggregateRating: { value: 8, count: 3, best: 10 } }), site),
    "Product",
  );

  assert.deepEqual(product.aggregateRating, {
    "@type": "AggregateRating",
    ratingValue: 8,
    ratingCount: 3,
    bestRating: 10,
  });
});

test("a product that nobody rated has no rating and writes no line", () => {
  for (const value of [0, 4.5]) {
    const { logger, entries } = createTestLogger();
    const doc = productDoc({ aggregateRating: { value, count: 0 } });

    assert.equal("aggregateRating" in nodeOf(resolveJsonLd(doc, site, { logger }), "Product"), false);
    assert.deepEqual(entries, []);
  }
});

test("skips an invalid rating and logs once", () => {
  for (const aggregateRating of [
    { value: Number.NaN, count: 3 },
    { value: 6, count: 3 },
    { value: 0, count: 3 },
    { value: 11, count: 3, best: 10 },
    { value: 4, count: 3, best: Number.POSITIVE_INFINITY },
    { value: 4, count: 1.5 },
    { value: 4, count: -1 },
  ]) {
    const { logger, entries } = createTestLogger();
    const jsonLd = resolveJsonLd(productDoc({ aggregateRating }), site, { logger });

    assert.equal("aggregateRating" in nodeOf(jsonLd, "Product"), false);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].event, "seo.schema.rating_skipped");
    assert.equal(entries[0].level, "warn");
    assert.equal(entries[0].documentId, "p-1");
  }
});

test("writes the language of the site on WebSite and Article", () => {
  const doc = toSeoDocument(
    { id: 9, title: "News" },
    { path: "/news", entity: { kind: "article", author: { id: "1", name: "Author" } } },
  );

  for (const [locale, language] of [
    ["fa_IR", "fa-IR"],
    ["fa-IR", "fa-IR"],
    ["fa", "fa"],
  ]) {
    const jsonLd = resolveJsonLd(doc, { ...site, locale });

    assert.equal(nodeOf(jsonLd, "WebSite").inLanguage, language);
    assert.equal(nodeOf(jsonLd, "Article").inLanguage, language);
  }

  assert.equal(resolveJsonLd(doc, site).includes("inLanguage"), false);
});

test("only resolveJsonLd reads the price and logs", (t) => {
  const capture = captureLogs();
  t.after(capture.restore);
  const doc = productDoc({ price: { amount: 1.5, unit: "IRT" } });

  resolveMetadata(doc, site);
  assert.deepEqual(capture.entries, []);

  resolveJsonLd(doc, site);
  assert.deepEqual(
    capture.entries.map((entry) => entry.event),
    ["seo.schema.offer_skipped"],
  );
});

test("resolveSeo joins the metadata and the JSON-LD", () => {
  const doc = productDoc(
    { price: { amount: 100, unit: "IRT" }, brand: { name: "Acme" } },
    { meta: { title: "Meta", description: "d" } },
  );

  assert.deepEqual(resolveSeo(doc, site), {
    metadata: resolveMetadata(doc, site),
    jsonLd: resolveJsonLd(doc, site),
  });
});

test("a product keeps its own name", () => {
  const doc = productDoc({}, { meta: { title: "Buy cheap shoes | Free shipping" } });
  const { metadata, jsonLd } = resolveSeo(doc, site);

  assert.equal(nodeOf(jsonLd, "Product").name, "Shoe X");
  assert.equal(metadata.title.absolute, "Buy cheap shoes | Free shipping | Shop");

  const untitled = productDoc({}, { title: "", meta: { title: "Meta" } });
  assert.equal(nodeOf(resolveJsonLd(untitled, site), "Product").name, "Meta");
});

test("Organization and WebSite always have a name", () => {
  const doc = toSeoDocument({ id: 11, title: "Page" }, { path: "/page" });

  for (const [settings, organization, website] of [
    [null, "shop.example", "shop.example"],
    [{ general: { siteName: " " }, organization: { name: " " } }, "shop.example", "shop.example"],
    [{ general: { siteName: "Shop" } }, "Shop", "Shop"],
    [{ organization: { name: "Shop Org" } }, "Shop Org", "Shop Org"],
    [{ general: { siteName: "Shop" }, organization: { name: "Shop Org" } }, "Shop Org", "Shop"],
  ]) {
    const jsonLd = resolveJsonLd(doc, toSeoSite(settings, { url: "https://shop.example" }));

    assert.equal(nodeOf(jsonLd, "Organization").name, organization);
    assert.equal(nodeOf(jsonLd, "WebSite").name, website);
  }
});
