import assert from "node:assert/strict";
import test from "node:test";
import { nexloadSeo } from "../../dist/payload/index.js";

function makeBaseConfig(overrides = {}) {
  return {
    collections: [
      {
        slug: "posts",
        fields: [
          { name: "title", type: "text" },
          { name: "slug", type: "text" },
        ],
      },
      {
        slug: "media",
        upload: true,
        fields: [{ name: "alt", type: "text" }],
      },
    ],
    ...overrides,
  };
}

function findFieldByName(fields, name) {
  for (const field of fields ?? []) {
    if ("name" in field && field.name === name) {
      return field;
    }
    if (field.type === "tabs") {
      for (const tab of field.tabs) {
        const match = findFieldByName(tab.fields, name);
        if (match) return match;
      }
    }
    if ("fields" in field && Array.isArray(field.fields)) {
      const match = findFieldByName(field.fields, name);
      if (match) return match;
    }
  }
  return undefined;
}

test("adds canonical and robots fields to the meta group", () => {
  const canManage = () => true;
  const plugin = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: canManage },
    uploadsCollection: "media",
    collections: {
      posts: { path: (doc) => `/posts/${doc.slug ?? ""}` },
    },
  });

  const result = plugin(makeBaseConfig());
  const posts = result.collections.find((c) => c.slug === "posts");
  const tabsField = posts.fields.find((f) => f.type === "tabs");
  const seoTab = tabsField.tabs.find((t) => t.label === "SEO");
  const metaGroup = seoTab.fields.find((f) => f.type === "group" && f.name === "meta");

  assert.ok(metaGroup);
  assert.equal(metaGroup.admin?.className, "nexload-seo-meta");

  const metaNames = metaGroup.fields.map((f) => f.name);
  for (const expected of [
    "title",
    "description",
    "canonicalUrl",
    "noIndex",
    "noFollow",
    "noSnippet",
  ]) {
    assert.equal(metaNames.includes(expected), true, `missing meta field ${expected}`);
  }

  const publishedAt = findFieldByName(posts.fields, "publishedAt");
  const contentUpdatedAt = findFieldByName(posts.fields, "contentUpdatedAt");
  assert.equal(publishedAt?.type, "date");
  assert.equal(publishedAt?.admin?.readOnly, true);
  assert.equal(publishedAt?.admin?.position, "sidebar");
  assert.equal(contentUpdatedAt?.type, "date");
  assert.equal(contentUpdatedAt?.admin?.readOnly, true);
  assert.equal(contentUpdatedAt?.admin?.position, "sidebar");
});

test("canonical validation", () => {
  const plugin = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  });

  const result = plugin(makeBaseConfig());
  const posts = result.collections.find((c) => c.slug === "posts");
  const canonical = findFieldByName(posts.fields, "canonicalUrl");

  assert.equal(canonical.validate("/a", {}), true);
  assert.equal(typeof canonical.validate("https://other.example/a", {}), "string");
});

test("adds seo-settings with four named tabs", () => {
  const plugin = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    uploadsCollection: "media",
    sitemapSources: ["posts", "products"],
    collections: { posts: {} },
  });

  const result = plugin(makeBaseConfig());
  const globalConfig = result.globals.find((g) => g.slug === "seo-settings");

  assert.ok(globalConfig);
  const tabsField = globalConfig.fields.find((f) => f.type === "tabs");
  assert.deepEqual(
    tabsField.tabs.map((t) => t.name),
    ["general", "organization", "robots", "sitemap"],
  );

  const generalTab = tabsField.tabs[0];
  const titleTemplate = findFieldByName(generalTab.fields, "titleTemplate");
  assert.equal(titleTemplate.validate("%s | x", {}), true);
  assert.equal(typeof titleTemplate.validate("x", {}), "string");
  assert.equal(typeof titleTemplate.validate("%s %s", {}), "string");

  const sitemapTab = tabsField.tabs[3];
  const disabledSources = findFieldByName(sitemapTab.fields, "disabledSources");
  assert.deepEqual(disabledSources.options, ["posts", "products"]);

  const withoutOptional = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  })(makeBaseConfig());
  const minimalGlobal = withoutOptional.globals.find((g) => g.slug === "seo-settings");
  const minimalTabs = minimalGlobal.fields.find((f) => f.type === "tabs");
  assert.equal(findFieldByName(minimalTabs.tabs[0].fields, "defaultImage"), undefined);
  assert.equal(findFieldByName(minimalTabs.tabs[1].fields, "logo"), undefined);
  assert.equal(findFieldByName(minimalTabs.tabs[3].fields, "disabledSources"), undefined);
});

test("forwards access callbacks", () => {
  const canManage = () => false;
  const plugin = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: canManage },
    collections: { posts: {} },
  });

  const result = plugin(makeBaseConfig());
  const globalConfig = result.globals.find((g) => g.slug === "seo-settings");

  assert.equal(globalConfig.access.update, canManage);
  assert.equal(globalConfig.access.read({}), true);
});

test("overrides the Persian character label", () => {
  const plugin = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  });

  const result = plugin(
    makeBaseConfig({
      i18n: {
        translations: {
          fa: {
            customKey: "مقدار سفارشی",
          },
        },
      },
    }),
  );

  const fa = result.i18n.translations.fa;
  const faPluginSeo = fa["plugin-seo"];

  assert.equal(fa.customKey, "مقدار سفارشی");
  for (const key of ["characterCount", "lengthTipDescription", "lengthTipTitle"]) {
    assert.equal(faPluginSeo[key].includes("کلمه"), false, `${key} still contains کلمه`);
    assert.equal(faPluginSeo[key].includes("نویسه"), true, `${key} should contain نویسه`);
  }
});

test("rejects bad options", () => {
  const validAccess = { update: () => true };

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "http://shop.example",
        settingsAccess: validAccess,
        collections: { posts: {} },
      }),
    TypeError,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: {},
        collections: { posts: {} },
      }),
    /\[nexload-seo\]/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        collections: { posts: {} },
      })(makeBaseConfig({ experimental: { localizeStatus: true } })),
    /\[nexload-seo\]/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        collections: { missing: {} },
      })(makeBaseConfig()),
    /\[nexload-seo\]/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        uploadsCollection: "missing-media",
        collections: { posts: {} },
      })(makeBaseConfig()),
    /\[nexload-seo\]/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        redirects: true,
        collections: { posts: { path: (doc) => `/posts/${doc.slug ?? ""}` } },
      })(makeBaseConfig()),
    /\[nexload-seo\]/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        redirects: true,
        collections: { posts: {} },
      })(
        makeBaseConfig({
          collections: [
            ...makeBaseConfig().collections,
            { slug: "redirects", fields: [] },
          ],
        }),
      ),
    /\[nexload-seo\]/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        collections: { posts: {} },
      })(
        makeBaseConfig({
          collections: [
            {
              slug: "posts",
              fields: [{ name: "publishedAt", type: "date" }],
            },
          ],
        }),
      ),
    /\[nexload-seo\]/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        redirects: true,
        collections: {
          posts: { path: (doc) => `/posts/${doc.slug ?? ""}` },
        },
      })(
        makeBaseConfig({
          collections: [
            ...makeBaseConfig().collections,
            {
              slug: "redirects",
              fields: [
                { name: "from", type: "text" },
                {
                  name: "to",
                  type: "group",
                  fields: [
                    {
                      name: "reference",
                      type: "relationship",
                      relationTo: ["pages"],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      ),
    /\[nexload-seo\] @payloadcms\/plugin-redirects "collections" must include "posts"/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        collections: { posts: {} },
      })(
        makeBaseConfig({
          collections: [
            {
              slug: "posts",
              fields: [
                {
                  type: "tabs",
                  tabs: [
                    {
                      label: "x",
                      fields: [{ name: "publishedAt", type: "date" }],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      ),
    /\[nexload-seo\] collection "posts" already defines "publishedAt"/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        collections: { users: {} },
      })(
        makeBaseConfig({
          collections: [
            {
              slug: "users",
              auth: true,
              fields: [],
            },
          ],
        }),
      ),
    /\[nexload-seo\] collection "users" is an auth collection; SEO fields are not supported on auth collections/,
  );
});

test("seo-settings path validators require leading slash", () => {
  const transformed = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  })(makeBaseConfig());

  const globalConfig = transformed.globals.find((g) => g.slug === "seo-settings");
  const tabsField = globalConfig.fields[0];
  const robotsTab = tabsField.tabs.find((t) => t.name === "robots");
  const sitemapTab = tabsField.tabs.find((t) => t.name === "sitemap");
  const disallowPath = robotsTab.fields.find((f) => f.name === "disallow").fields[0];
  const excludePath = sitemapTab.fields.find((f) => f.name === "excludePaths").fields[0];

  assert.equal(disallowPath.validate("admin"), "Path must start with /");
  assert.equal(disallowPath.validate("/admin"), true);
  assert.equal(excludePath.validate("?x=1"), "Path must start with /");
  assert.equal(excludePath.validate("/admin"), true);
});
