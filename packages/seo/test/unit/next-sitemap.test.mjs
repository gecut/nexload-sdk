import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createTestLogger } from "@nexload-sdk/logger/testing";
import { toSeoDocument, toSeoSite } from "../../dist/index.js";
import { createSitemap } from "../../dist/next/index.js";

const require = createRequire(import.meta.url);

function makeSite(overrides = {}) {
  return toSeoSite(
    {
      general: {
        siteName: "Shop",
        indexing: overrides.indexing ?? true,
      },
      sitemap: {
        disabledSources: overrides.disabledSources ?? [],
        excludePaths: (overrides.excludePaths ?? []).map((path) => ({ path })),
        images: overrides.images ?? true,
      },
    },
    { url: "https://shop.example" },
  );
}

function makeDoc(id, path, overrides = {}) {
  return toSeoDocument(
    {
      id,
      title: `Doc ${id}`,
      publishedAt: overrides.publishedAt,
      contentUpdatedAt: overrides.contentUpdatedAt,
      meta: overrides.meta,
    },
    {
      path,
      entity: overrides.entity,
    },
  );
}

test("reads every page so entry 51 is present", async () => {
  const pages = [
    Array.from({ length: 25 }, (_, i) => makeDoc(i + 1, `/p/${i + 1}`)),
    Array.from({ length: 25 }, (_, i) => makeDoc(i + 26, `/p/${i + 26}`)),
    Array.from({ length: 25 }, (_, i) => makeDoc(i + 51, `/p/${i + 51}`)),
  ];

  const sitemap = createSitemap({
    site: makeSite(),
    sources: {
      products: async (page) => ({
        docs: pages[page - 1] ?? [],
        hasNextPage: page < 3,
      }),
    },
  });

  const entries = await sitemap();

  assert.equal(entries.length, 75);
  assert.equal(
    entries.some((entry) => entry.url === "https://shop.example/p/51"),
    true,
  );
});

test("one failing source keeps the rest", async () => {
  const { logger, entries: logEntries } = createTestLogger();

  const sitemap = createSitemap({
    site: makeSite(),
    logger,
    onSourceError: "skip",
    sources: {
      a: async () => ({
        docs: [makeDoc(1, "/a-1")],
        hasNextPage: false,
      }),
      b: async (page) => {
        if (page === 1) {
          return { docs: [makeDoc(2, "/b-1")], hasNextPage: true };
        }
        throw new Error("boom on page 2");
      },
    },
  });

  const entries = await sitemap();

  assert.deepEqual(
    entries.map((entry) => entry.url),
    ["https://shop.example/a-1"],
  );

  const failedLogs = logEntries.filter((entry) => entry.event === "seo.sitemap.source_failed");
  assert.equal(failedLogs.length, 1);
  assert.equal(failedLogs[0].source, "b");
  assert.equal(failedLogs[0].level, "warn");
});

test("all failing sources throw", async () => {
  const { logger, entries: logEntries } = createTestLogger();

  const sitemap = createSitemap({
    site: makeSite(),
    logger,
    onSourceError: "skip",
    sources: {
      a: async () => {
        throw new Error("a failed");
      },
      b: async () => {
        throw new Error("b failed");
      },
    },
  });

  await assert.rejects(() => sitemap(), /All sitemap sources failed/);
  assert.equal(
    logEntries.filter((entry) => entry.event === "seo.sitemap.source_failed").length,
    2,
  );
});

test("site noindex returns an empty sitemap without reading sources", async () => {
  let called = 0;

  const sitemap = createSitemap({
    site: makeSite({ indexing: false }),
    sources: {
      pages: async () => {
        called += 1;
        return { docs: [makeDoc(1, "/about")], hasNextPage: false };
      },
    },
  });

  const entries = await sitemap();

  assert.deepEqual(entries, []);
  assert.equal(called, 0);
});

test("filters noindex, canonicalized, excluded and disabled; dedupes", async () => {
  let disabledCalled = 0;

  const sitemap = createSitemap({
    site: makeSite({
      disabledSources: ["ignored"],
      excludePaths: ["/admin", "/بخش خصوصی"],
    }),
    sources: {
      ignored: async () => {
        disabledCalled += 1;
        return { docs: [makeDoc(1, "/ignored")], hasNextPage: false };
      },
      first: async () => ({
        docs: [
          makeDoc(2, "/ok"),
          makeDoc(3, "/no-index", { meta: { noIndex: true } }),
          makeDoc(4, "/canonicalized", { meta: { canonicalUrl: "/other" } }),
          makeDoc(5, "/admin"),
          makeDoc(6, "/admin/users"),
          makeDoc(7, "/بخش خصوصی/secret"),
          makeDoc(8, "/admin-public"),
        ],
        hasNextPage: false,
      }),
      second: async () => ({
        docs: [
          makeDoc(9, "/ok", { contentUpdatedAt: "2026-05-01T00:00:00.000Z" }),
          makeDoc(10, "/second"),
        ],
        hasNextPage: false,
      }),
    },
  });

  const entries = await sitemap();

  assert.equal(disabledCalled, 0);
  assert.deepEqual(
    entries.map((entry) => entry.url),
    [
      "https://shop.example/ok",
      "https://shop.example/admin-public",
      "https://shop.example/second",
    ],
  );
  assert.equal(entries[0].lastModified, undefined);
});

test("uses contentUpdatedAt and product images", async () => {
  const docWithBothDates = makeDoc(1, "/shop/item-1", {
    publishedAt: "2026-01-01T00:00:00.000Z",
    contentUpdatedAt: "2026-02-01T00:00:00.000Z",
    entity: {
      kind: "product",
      sku: "SKU-1",
      images: ["/img/1.jpg", "https://cdn.example/2.jpg"],
      inStock: true,
    },
  });
  const docWithPublishedOnly = makeDoc(2, "/blog/post-1", {
    publishedAt: "2026-01-15T00:00:00.000Z",
    entity: {
      kind: "article",
      author: { id: "a1", name: "Sara" },
    },
  });

  const withImages = createSitemap({
    site: makeSite({ images: true }),
    sources: {
      all: async () => ({ docs: [docWithBothDates, docWithPublishedOnly], hasNextPage: false }),
    },
  });

  const entriesWithImages = await withImages();
  assert.deepEqual(entriesWithImages, [
    {
      url: "https://shop.example/shop/item-1",
      lastModified: "2026-02-01T00:00:00.000Z",
      images: ["https://shop.example/img/1.jpg", "https://cdn.example/2.jpg"],
    },
    {
      url: "https://shop.example/blog/post-1",
      lastModified: "2026-01-15T00:00:00.000Z",
    },
  ]);

  const withoutImages = createSitemap({
    site: makeSite({ images: false }),
    sources: {
      all: async () => ({ docs: [docWithBothDates], hasNextPage: false }),
    },
  });

  const entriesWithoutImages = await withoutImages();
  assert.equal("images" in entriesWithoutImages[0], false);
  assert.deepEqual(entriesWithoutImages, [
    {
      url: "https://shop.example/shop/item-1",
      lastModified: "2026-02-01T00:00:00.000Z",
    },
  ]);
});

test("a never-ending source fails after 1000 pages", async () => {
  const { logger, entries: logEntries } = createTestLogger();
  let calls = 0;

  const sitemap = createSitemap({
    site: makeSite(),
    logger,
    onSourceError: "skip",
    sources: {
      ok: async () => ({
        docs: [makeDoc(1, "/ok")],
        hasNextPage: false,
      }),
      infinite: async (page) => {
        calls += 1;
        return {
          docs: [makeDoc(page, `/inf/${page}`)],
          hasNextPage: true,
        };
      },
    },
  });

  const entries = await sitemap();

  assert.equal(calls, 1000);
  assert.deepEqual(
    entries.map((entry) => entry.url),
    ["https://shop.example/ok"],
  );
  const failedLogs = logEntries.filter((entry) => entry.event === "seo.sitemap.source_failed");
  assert.equal(failedLogs.length, 1);
  assert.equal(failedLogs[0].source, "infinite");
});

test("warns at 45000 URLs", async () => {
  const { logger, entries: logEntries } = createTestLogger();
  const docs = Array.from({ length: 45000 }, (_, i) => makeDoc(i + 1, `/u/${i + 1}`));

  const sitemap = createSitemap({
    site: makeSite(),
    logger,
    sources: {
      big: async () => ({ docs, hasNextPage: false }),
    },
  });

  const entries = await sitemap();

  assert.equal(entries.length, 45000);
  const warnings = logEntries.filter((entry) => entry.event === "seo.sitemap.size_warning");
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].level, "warn");
  assert.equal(warnings[0].count, 45000);
});

test("escapes XML special characters in returned url and images", async () => {
  const sitemap = createSitemap({
    site: makeSite({ images: true }),
    sources: {
      pages: async () => ({
        docs: [
          makeDoc(1, "/browse?page=2&sort=name", {
            entity: {
              kind: "product",
              sku: "SKU-2",
              images: ["/img?a=1&b=2"],
              inStock: true,
            },
          }),
        ],
        hasNextPage: false,
      }),
    },
  });

  const entries = await sitemap();

  assert.equal(entries.length, 1);
  assert.equal(entries[0].url, "https://shop.example/browse?page=2&amp;sort=name");
  assert.deepEqual(entries[0].images, ["https://shop.example/img?a=1&amp;b=2"]);
});

test("excludes normalized pathnames regardless of trailing slash or query", async () => {
  const sitemap = createSitemap({
    site: makeSite({ excludePaths: ["/admin/"] }),
    sources: {
      pages: async () => ({
        docs: [
          makeDoc(1, "/admin"),
          makeDoc(2, "/admin?page=2"),
          makeDoc(3, "/admin/x"),
          makeDoc(4, "/admin-public"),
        ],
        hasNextPage: false,
      }),
    },
  });

  const entries = await sitemap();

  assert.deepEqual(
    entries.map((entry) => entry.url),
    ["https://shop.example/admin-public"],
  );
});

test("normalizes valid lastModified timestamps and omits invalid ones", async () => {
  const sitemap = createSitemap({
    site: makeSite(),
    sources: {
      pages: async () => ({
        docs: [
          makeDoc(1, "/valid", { contentUpdatedAt: "2026-01-01T00:00:00Z" }),
          makeDoc(2, "/invalid", { contentUpdatedAt: "bad&date" }),
        ],
        hasNextPage: false,
      }),
    },
  });

  const entries = await sitemap();

  assert.equal(entries[0].lastModified, "2026-01-01T00:00:00.000Z");
  assert.equal("lastModified" in entries[1], false);
});

test("omits malformed product image URLs and keeps the page entry", async () => {
  const sitemap = createSitemap({
    site: makeSite({ images: true }),
    sources: {
      pages: async () => ({
        docs: [
          makeDoc(1, "/shop/item-bad-img", {
            entity: {
              kind: "product",
              sku: "SKU-BAD",
              images: ["https://"],
              inStock: true,
            },
          }),
          makeDoc(2, "/shop/item-mixed-img", {
            entity: {
              kind: "product",
              sku: "SKU-MIXED",
              images: ["https://", "/img/ok.jpg"],
              inStock: true,
            },
          }),
        ],
        hasNextPage: false,
      }),
    },
  });

  const entries = await sitemap();

  assert.equal(entries.length, 2);
  assert.equal(entries[0].url, "https://shop.example/shop/item-bad-img");
  assert.equal("images" in entries[0], false);
  assert.deepEqual(entries[1].images, ["https://shop.example/img/ok.jpg"]);
});

test("ignores exclusion entries that do not start with /", async () => {
  const withoutSlash = createSitemap({
    site: makeSite({ excludePaths: ["?x=1", "#a"] }),
    sources: {
      pages: async () => ({
        docs: [makeDoc(1, "/"), makeDoc(2, "/about")],
        hasNextPage: false,
      }),
    },
  });

  const entries = await withoutSlash();
  assert.deepEqual(
    entries.map((entry) => entry.url),
    ["https://shop.example/", "https://shop.example/about"],
  );

  const rootExcluded = createSitemap({
    site: makeSite({ excludePaths: ["/"] }),
    sources: {
      pages: async () => ({
        docs: [makeDoc(1, "/"), makeDoc(2, "/about")],
        hasNextPage: false,
      }),
    },
  });

  assert.deepEqual(await rootExcluded(), []);
});

test("falls back to page path on invalid canonicalUrl and keeps other pages of the same source", async () => {
  const sitemap = createSitemap({
    site: makeSite(),
    sources: {
      pages: async () => ({
        docs: [
          makeDoc(1, "/bad-canonical", { meta: { canonicalUrl: "https://" } }),
          makeDoc(2, "/good-page"),
        ],
        hasNextPage: false,
      }),
    },
  });

  const entries = await sitemap();

  assert.deepEqual(
    entries.map((entry) => entry.url),
    ["https://shop.example/bad-canonical", "https://shop.example/good-page"],
  );
});

test("lists a page whose canonical has a redundant trailing slash", async () => {
  const sitemap = createSitemap({
    site: makeSite(),
    sources: {
      pages: async () => ({
        docs: [makeDoc(1, "/a", { meta: { canonicalUrl: "/a/" } }), makeDoc(2, "/b")],
        hasNextPage: false,
      }),
    },
  });

  assert.deepEqual(
    (await sitemap()).map((entry) => entry.url),
    ["https://shop.example/a", "https://shop.example/b"],
  );
});

test("writes page and image URLs with their legal characters and host", async () => {
  const sitemap = createSitemap({
    site: makeSite(),
    sources: {
      products: async () => ({
        docs: [
          makeDoc(1, "/shop/a,b", {
            entity: {
              kind: "product",
              sku: "S",
              images: ["//cdn.example/a.jpg", "https://img.example/rs:fill:300/a.jpg@webp"],
              inStock: true,
            },
          }),
        ],
        hasNextPage: false,
      }),
    },
  });
  const [entry] = await sitemap();

  assert.equal(entry.url, "https://shop.example/shop/a,b");
  assert.deepEqual(entry.images, [
    "https://cdn.example/a.jpg",
    "https://img.example/rs:fill:300/a.jpg@webp",
  ]);
});

test("a failed source fails the sitemap by default", async () => {
  const { logger, entries } = createTestLogger();
  const boom = new Error("boom");

  for (const onSourceError of [undefined, "throw"]) {
    const sitemap = createSitemap({
      site: makeSite(),
      logger,
      onSourceError,
      sources: {
        static: async () => ({ docs: [makeDoc(1, "/")], hasNextPage: false }),
        posts: async () => {
          throw boom;
        },
      },
    });

    await assert.rejects(
      () => sitemap(),
      (error) => error.message === "Sitemap sources failed: posts" && error.cause === boom,
    );
  }

  // The caller gets the error, so nothing is logged.
  assert.equal(entries.length, 0);
});

test("two failed sources are both named, in declaration order", async () => {
  const errorA = new Error("a failed");
  const errorB = new Error("b failed");
  const sitemap = createSitemap({
    site: makeSite(),
    sources: {
      a: async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        throw errorA;
      },
      ok: async () => ({ docs: [makeDoc(1, "/")], hasNextPage: false }),
      b: async () => {
        throw errorB;
      },
    },
  });

  await assert.rejects(
    () => sitemap(),
    (error) => {
      assert.equal(error.message, "Sitemap sources failed: a, b");
      assert.ok(error.cause instanceof AggregateError);
      assert.deepEqual(error.cause.errors, [errorA, errorB]);
      assert.equal(error.cause.errors[0], errorA);

      return true;
    },
  );
});

test("a disabled source does not fail the sitemap", async () => {
  const sitemap = createSitemap({
    site: makeSite({ disabledSources: ["posts"] }),
    sources: {
      static: async () => ({ docs: [makeDoc(1, "/")], hasNextPage: false }),
      posts: async () => {
        throw new Error("boom");
      },
    },
  });

  assert.equal((await sitemap()).length, 1);
});

test("a source that throws synchronously is a failed source", async () => {
  const boom = new Error("boom");
  const sources = {
    posts: () => {
      throw boom;
    },
    static: async () => ({ docs: [makeDoc(1, "/")], hasNextPage: false }),
  };

  await assert.rejects(
    () => createSitemap({ site: makeSite(), sources })(),
    (error) => error.message === "Sitemap sources failed: posts" && error.cause === boom,
  );

  const { logger, entries } = createTestLogger();
  const skipping = createSitemap({ site: makeSite(), logger, sources, onSourceError: "skip" });

  assert.equal((await skipping()).length, 1);
  assert.equal(entries.length, 1);
});

test("an unknown onSourceError is refused at once", () => {
  for (const onSourceError of ["ignore", "", null, true]) {
    assert.throws(
      () => createSitemap({ site: makeSite(), sources: {}, onSourceError }),
      (error) => error instanceof TypeError && error.message.includes("onSourceError"),
    );
  }
});

test("sources run at the same time and merge in declaration order", { timeout: 5000 }, async () => {
  const started = { first: Promise.withResolvers(), second: Promise.withResolvers() };
  const finished = [];
  const secondFinished = Promise.withResolvers();

  const sitemap = createSitemap({
    site: makeSite(),
    sources: {
      first: async () => {
        started.first.resolve();
        await started.second.promise;
        await secondFinished.promise;
        finished.push("first");

        return {
          docs: [
            makeDoc(1, "/shared", { contentUpdatedAt: "2026-01-01T00:00:00.000Z" }),
            makeDoc(2, "/first"),
          ],
          hasNextPage: false,
        };
      },
      second: async () => {
        started.second.resolve();
        await started.first.promise;
        finished.push("second");
        secondFinished.resolve();

        return {
          docs: [
            makeDoc(3, "/second"),
            makeDoc(4, "/shared", { contentUpdatedAt: "2026-02-02T00:00:00.000Z" }),
          ],
          hasNextPage: false,
        };
      },
    },
  });

  const entries = await sitemap();

  assert.deepEqual(finished, ["second", "first"]);
  assert.deepEqual(
    entries.map((entry) => entry.url),
    ["https://shop.example/shared", "https://shop.example/first", "https://shop.example/second"],
  );
  assert.equal(entries[0].lastModified, "2026-01-01T00:00:00.000Z");
});

test("says when the sitemap is over the limit of 50,000 URLs", async () => {
  const docs = Array.from({ length: 50001 }, (_, i) => makeDoc(i + 1, `/u/${i + 1}`));

  for (const [count, message] of [
    [50000, "Sitemap is close to the 50,000 URL limit"],
    [50001, "Sitemap is over the 50,000 URL limit"],
  ]) {
    const { logger, entries: logEntries } = createTestLogger();
    const sitemap = createSitemap({
      site: makeSite(),
      logger,
      sources: { big: async () => ({ docs: docs.slice(0, count), hasNextPage: false }) },
    });

    assert.equal((await sitemap()).length, count);
    assert.equal(logEntries.length, 1);
    assert.equal(logEntries[0].event, "seo.sitemap.size_warning");
    assert.equal(logEntries[0].level, "warn");
    assert.equal(logEntries[0].count, count);
    assert.equal(logEntries[0].msg, message);
  }
});

test("Next.js writes the entries as XML with one escape", async () => {
  const {
    resolveRouteData,
  } = require("next/dist/build/webpack/loaders/metadata/resolve-route-data.js");
  const sitemap = createSitemap({
    site: makeSite(),
    sources: { pages: async () => ({ docs: [makeDoc(1, "/a?x=1&y=2")], hasNextPage: false }) },
  });
  const xml = resolveRouteData(await sitemap(), "sitemap");

  assert.ok(xml.includes("<loc>https://shop.example/a?x=1&amp;y=2</loc>"), xml);
  assert.equal(xml.split("&").length, 2);
});
