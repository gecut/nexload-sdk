import assert from "node:assert/strict";
import test from "node:test";

import { redirectsPlugin } from "@payloadcms/plugin-redirects";

import { readRedirectType } from "../../dist/internal.js";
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
    /\[nexload-seo\] experimental\.localizeStatus is not supported$/,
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

test("rejects config.localization and duplicate seo-settings global", () => {
  const validAccess = { update: () => true };

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        collections: { posts: {} },
      })(
        makeBaseConfig({
          localization: {
            locales: ["en", "fa"],
            defaultLocale: "en",
          },
        }),
      ),
    /\[nexload-seo\] Payload content localization \(config\.localization\) is not supported$/,
  );

  assert.throws(
    () =>
      nexloadSeo({
        siteUrl: "https://shop.example",
        settingsAccess: validAccess,
        collections: { posts: {} },
      })(
        makeBaseConfig({
          globals: [{ slug: "seo-settings", fields: [] }],
        }),
      ),
    /\[nexload-seo\] a global named "seo-settings" already exists/,
  );
});

test("validators return Persian messages when req.i18n.language is fa and English otherwise", () => {
  const transformed = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  })(makeBaseConfig());

  const faOpts = { req: { i18n: { language: "fa" } } };
  const enOpts = { req: { i18n: { language: "en" } } };

  const posts = transformed.collections.find((c) => c.slug === "posts");
  const canonical = findFieldByName(posts.fields, "canonicalUrl");
  assert.equal(
    canonical.validate("https://other.example/a", faOpts),
    "یک مسیر که با / شروع میشود یا آدرس https روی https://shop.example وارد کنید",
  );
  assert.equal(
    canonical.validate("https://other.example/a", enOpts),
    "Use a path that starts with / or an https URL on https://shop.example",
  );
  assert.equal(canonical.validate("/a#frag", faOpts), "آدرس کنونیکال نباید # داشته باشد");
  assert.equal(
    canonical.validate("https://u:p@shop.example/a", faOpts),
    "آدرس کنونیکال نباید نام کاربری یا رمز داشته باشد",
  );

  const globalConfig = transformed.globals.find((g) => g.slug === "seo-settings");
  const tabsField = globalConfig.fields[0];
  const generalTab = tabsField.tabs.find((t) => t.name === "general");
  const organizationTab = tabsField.tabs.find((t) => t.name === "organization");
  const robotsTab = tabsField.tabs.find((t) => t.name === "robots");

  const titleTemplate = findFieldByName(generalTab.fields, "titleTemplate");
  assert.equal(titleTemplate.validate("no-placeholder", faOpts), "قالب عنوان باید دقیقا یک بار %s داشته باشد");
  assert.equal(titleTemplate.validate("no-placeholder", enOpts), "Title template must contain %s exactly once");

  const sameAsUrl = findFieldByName(organizationTab.fields, "sameAs").fields[0];
  assert.equal(sameAsUrl.validate("http://example.com", faOpts), "آدرس باید با https شروع شود");
  assert.equal(sameAsUrl.validate("http://example.com", enOpts), "Enter a valid https:// URL");

  const disallowPath = findFieldByName(robotsTab.fields, "disallow").fields[0];
  assert.equal(disallowPath.validate("admin", faOpts), "مسیر باید با / شروع شود");
  assert.equal(disallowPath.validate("admin", enOpts), "Path must start with /");
});

test("places publishedAt and contentUpdatedAt as top-level sidebar fields outside tabs", () => {
  const transformed = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  })(makeBaseConfig());

  const posts = transformed.collections.find((c) => c.slug === "posts");
  const tabsField = posts.fields.find((f) => f.type === "tabs");
  const topPublishedAt = posts.fields.find((f) => "name" in f && f.name === "publishedAt");
  const topContentUpdatedAt = posts.fields.find(
    (f) => "name" in f && f.name === "contentUpdatedAt",
  );

  assert.ok(topPublishedAt, "publishedAt should be a top-level field");
  assert.equal(topPublishedAt.admin?.position, "sidebar");
  assert.ok(topContentUpdatedAt, "contentUpdatedAt should be a top-level field");
  assert.equal(topContentUpdatedAt.admin?.position, "sidebar");
  assert.equal(findFieldByName(tabsField.tabs.flatMap((t) => t.fields), "publishedAt"), undefined);
  assert.equal(
    findFieldByName(tabsField.tabs.flatMap((t) => t.fields), "contentUpdatedAt"),
    undefined,
  );
});

test("rejects an existing top-level meta field on configured collections", () => {
  const plugin = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  });

  assert.throws(
    () =>
      plugin({
        collections: [
          {
            slug: "posts",
            fields: [
              { name: "title", type: "text" },
              { name: "meta", type: "group", fields: [{ name: "title", type: "text" }] },
            ],
          },
        ],
      }),
    /\[nexload-seo\] collection "posts" already defines "meta"; migrate it into the plugin-seo meta group first/,
  );

  assert.throws(
    () =>
      plugin({
        collections: [
          {
            slug: "posts",
            fields: [
              {
                type: "row",
                fields: [{ name: "meta", type: "group", fields: [] }],
              },
            ],
          },
        ],
      }),
    /\[nexload-seo\] collection "posts" already defines "meta"; migrate it into the plugin-seo meta group first/,
  );
});

test("applies nexload-seo-meta className only to the SEO tab meta group", () => {
  const transformed = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  })({
    collections: [
      {
        slug: "posts",
        fields: [
          { name: "title", type: "text" },
          {
            name: "wrapper",
            type: "group",
            fields: [
              {
                name: "meta",
                type: "group",
                admin: { className: "custom-meta" },
                fields: [{ name: "note", type: "text" }],
              },
            ],
          },
        ],
      },
    ],
  });

  const posts = transformed.collections.find((c) => c.slug === "posts");
  const tabsField = posts.fields.find((f) => f.type === "tabs");
  const seoTab = tabsField.tabs.find((t) => t.label === "SEO");
  const seoMeta = seoTab.fields.find((f) => f.type === "group" && f.name === "meta");
  const wrapper = findFieldByName(posts.fields, "wrapper");
  const nestedMeta = wrapper.fields.find((f) => f.name === "meta");

  assert.equal(seoMeta.admin?.className, "nexload-seo-meta");
  assert.equal(nestedMeta.admin?.className, "custom-meta");
});

test("prepends SEO afterChange hook and preserves LIFO handoff across nested calls", async () => {
  const order = [];
  const consumerBefore = ({ data }) => {
    order.push("consumer:before");
    return data;
  };
  const consumerAfter = ({ doc }) => {
    order.push("consumer:after");
    return doc;
  };

  const transformed = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: {
      posts: {
        freshness: ["title"],
        path: (doc) => `/posts/${doc.slug}`,
      },
    },
  })({
    collections: [
      {
        slug: "posts",
        hooks: {
          beforeChange: [consumerBefore],
          afterChange: [consumerAfter],
        },
        fields: [
          { name: "title", type: "text" },
          { name: "slug", type: "text" },
        ],
      },
    ],
  });

  const posts = transformed.collections.find((c) => c.slug === "posts");
  assert.equal(posts.hooks.beforeChange[0], consumerBefore);
  assert.equal(posts.hooks.afterChange[1], consumerAfter);

  const seoBefore = posts.hooks.beforeChange[1];
  const seoAfter = posts.hooks.afterChange[0];

  const dbDocs = {
    "1": { id: "1", title: "Old Title", slug: "s1", contentUpdatedAt: "2026-01-01T00:00:00.000Z" },
  };
  const updates = [];
  const mockReq = {
    transactionID: "tx-1",
    payload: {
      db: {
        findOne: async ({ where }) => dbDocs[String(where.id.equals)] ?? null,
        updateOne: async ({ id, data }) => {
          updates.push({ id, data });
          dbDocs[String(id)] = { ...dbDocs[String(id)], ...data };
          return dbDocs[String(id)];
        },
      },
    },
  };

  const sharedContext = {};

  // Outer beforeChange pushes handoff A (title was "Old Title")
  await seoBefore({
    context: sharedContext,
    data: { title: "New Title", slug: "s1" },
    operation: "update",
    originalDoc: { id: "1" },
    req: mockReq,
  });

  // Simulate nested beforeChange pushing handoff B before outer afterChange runs
  dbDocs["1"] = { id: "1", title: "New Title", slug: "s1", contentUpdatedAt: "2026-01-01T00:00:00.000Z" };
  await seoBefore({
    context: sharedContext,
    data: { title: "New Title", slug: "s1" },
    operation: "update",
    originalDoc: { id: "1" },
    req: mockReq,
  });

  // Inner afterChange pops B (no freshness change)
  await seoAfter({
    context: sharedContext,
    doc: { id: "1", title: "New Title", slug: "s1", contentUpdatedAt: "2026-01-01T00:00:00.000Z" },
    req: mockReq,
  });
  assert.equal(updates.length, 0);

  // Outer afterChange pops A (sees Old Title -> New Title freshness change)
  await seoAfter({
    context: sharedContext,
    doc: { id: "1", title: "New Title", slug: "s1", contentUpdatedAt: "2026-01-01T00:00:00.000Z" },
    req: mockReq,
  });
  assert.equal(updates.length, 1);

  // Verify hook order when running afterChange hooks sequentially
  for (const hook of posts.hooks.afterChange) {
    await hook({ context: {}, doc: { id: "2" }, req: mockReq });
  }
  assert.deepEqual(order, ["consumer:after"]);
});

test("trash writes push their own draft-only handoff and preserve outer public-update handoff", async () => {
  const transformed = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: {
      posts: {
        freshness: ["title"],
        path: (doc) => `/posts/${doc.slug}`,
      },
    },
  })({
    collections: [
      {
        slug: "posts",
        trash: true,
        fields: [
          { name: "title", type: "text" },
          { name: "slug", type: "text" },
          { name: "deletedAt", type: "date" },
        ],
      },
    ],
  });

  const posts = transformed.collections.find((c) => c.slug === "posts");
  const seoBefore = posts.hooks.beforeChange[0];
  const seoAfter = posts.hooks.afterChange[0];

  const dbDocs = {
    "1": { id: "1", title: "Old Title", slug: "s1", contentUpdatedAt: "2026-01-01T00:00:00.000Z" },
  };
  const updates = [];
  const mockReq = {
    transactionID: "tx-1",
    payload: {
      db: {
        findOne: async ({ where }) => dbDocs[String(where.id.equals)] ?? null,
        updateOne: async ({ id, data }) => {
          updates.push({ id, data });
          dbDocs[String(id)] = { ...dbDocs[String(id)], ...data };
          return dbDocs[String(id)];
        },
      },
    },
  };

  const sharedContext = {};

  // Outer public-update push (title was "Old Title")
  await seoBefore({
    context: sharedContext,
    data: { title: "New Title", slug: "s1" },
    operation: "update",
    originalDoc: { id: "1" },
    req: mockReq,
  });

  // Nested trash write push + pop
  await seoBefore({
    context: sharedContext,
    data: { title: "New Title", slug: "s1", deletedAt: "2026-01-02T00:00:00.000Z" },
    operation: "update",
    originalDoc: { id: "1" },
    req: mockReq,
  });
  await seoAfter({
    context: sharedContext,
    doc: { id: "1", title: "New Title", slug: "s1", deletedAt: "2026-01-02T00:00:00.000Z" },
    req: mockReq,
  });
  assert.equal(updates.length, 0);

  // Outer pop still returns and processes the public-update entry
  dbDocs["1"] = { id: "1", title: "New Title", slug: "s1", contentUpdatedAt: "2026-01-01T00:00:00.000Z" };
  await seoAfter({
    context: sharedContext,
    doc: { id: "1", title: "New Title", slug: "s1", contentUpdatedAt: "2026-01-01T00:00:00.000Z" },
    req: mockReq,
  });
  assert.equal(updates.length, 1);
});

test("afterChange stamps the matching published version and leaves newer draft versions untouched", async () => {
  const transformed = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: {
      posts: {
        freshness: ["title"],
        path: (doc) => `/posts/${doc.slug}`,
      },
    },
  })({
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
  });

  const posts = transformed.collections.find((c) => c.slug === "posts");
  const seoBefore = posts.hooks.beforeChange[0];
  const seoAfter = posts.hooks.afterChange[0];

  const publishedUpdatedAt = "2026-01-02T00:00:00.000Z";
  const dbDocs = {
    "1": {
      id: "1",
      title: "Old Title",
      slug: "s1",
      _status: "published",
      contentUpdatedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  };
  const versionRows = [
    {
      id: "v-draft-newer",
      parent: "1",
      updatedAt: "2026-01-03T00:00:00.000Z",
      version: {
        title: "Newer Draft",
        _status: "draft",
        updatedAt: "2026-01-03T00:00:00.000Z",
        contentUpdatedAt: "2026-01-01T00:00:00.000Z",
      },
    },
    {
      id: "v-published-current",
      parent: "1",
      updatedAt: publishedUpdatedAt,
      version: {
        title: "New Title",
        _status: "published",
        updatedAt: publishedUpdatedAt,
        contentUpdatedAt: "2026-01-01T00:00:00.000Z",
      },
    },
  ];
  const versionUpdates = [];
  const mockReq = {
    transactionID: "tx-1",
    payload: {
      db: {
        findOne: async ({ where }) => dbDocs[String(where.id.equals)] ?? null,
        updateOne: async ({ id, data }) => {
          dbDocs[String(id)] = { ...dbDocs[String(id)], ...data };
          return dbDocs[String(id)];
        },
        findVersions: async ({ where }) => {
          const filtered = versionRows.filter((row) => {
            if (where?.parent?.equals !== undefined && row.parent !== where.parent.equals) {
              return false;
            }
            if (
              where?.["version._status"]?.equals !== undefined &&
              row.version._status !== where["version._status"].equals
            ) {
              return false;
            }
            if (
              where?.["version.updatedAt"]?.equals !== undefined &&
              row.version.updatedAt !== where["version.updatedAt"].equals
            ) {
              return false;
            }
            return true;
          });
          return { docs: filtered };
        },
        updateVersion: async ({ id, versionData }) => {
          versionUpdates.push({ id, versionData });
          const target = versionRows.find((r) => r.id === id);
          if (target) {
            target.version = { ...target.version, ...versionData.version };
          }
          return target;
        },
      },
    },
  };

  const sharedContext = {};
  await seoBefore({
    context: sharedContext,
    data: { title: "New Title", slug: "s1", _status: "published" },
    operation: "update",
    originalDoc: { id: "1" },
    req: mockReq,
  });

  dbDocs["1"] = {
    ...dbDocs["1"],
    title: "New Title",
    updatedAt: publishedUpdatedAt,
  };

  await seoAfter({
    context: sharedContext,
    doc: { ...dbDocs["1"] },
    req: mockReq,
  });

  assert.equal(versionUpdates.length, 1);
  assert.equal(versionUpdates[0].id, "v-published-current");
  assert.equal(
    versionRows.find((r) => r.id === "v-draft-newer").version.contentUpdatedAt,
    "2026-01-01T00:00:00.000Z",
  );
  assert.notEqual(
    versionRows.find((r) => r.id === "v-published-current").version.contentUpdatedAt,
    "2026-01-01T00:00:00.000Z",
  );
});

test("a create does not take over the entry that a refused update left for the same id", async () => {
  const transformed = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: { freshness: ["title"] } },
  })({ collections: [{ slug: "posts", fields: [{ name: "title", type: "text" }] }] });
  const { hooks } = transformed.collections.find((c) => c.slug === "posts");
  const updates = [];
  const rows = { 1: { id: 1, title: "Old", contentUpdatedAt: "2026-01-01T00:00:00.000Z" } };
  const req = {
    payload: {
      db: {
        findOne: async ({ where }) => rows[where.id.equals] ?? null,
        updateOne: async (args) => {
          updates.push(args);
        },
      },
    },
  };
  const context = {};

  // The update is refused after this hook, so its entry stays. Then the row is deleted, and a new row gets its id.
  await hooks.beforeChange[0]({ context, data: { title: "New" }, operation: "update", originalDoc: { id: 1 }, req });
  rows[1] = { id: 1, title: "Another post", contentUpdatedAt: "2026-01-01T00:00:00.000Z" };
  await hooks.beforeChange[0]({ context, data: { title: "Another post" }, operation: "create", req });
  await hooks.afterChange[0]({ context, doc: { ...rows[1] }, operation: "create", req });

  assert.deepEqual(updates, []);
});

test("checks the freshness names when Payload starts, before the onInit of the app", async () => {
  const started = [];
  const { onInit } = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: { freshness: ["title", "meta"] }, media: {} },
  })(makeBaseConfig({ onInit: (payload) => started.push(payload) }));
  const payloadWith = (...names) => ({
    collections: { posts: { config: { flattenedFields: names.map((name) => ({ name })) } } },
  });

  await assert.rejects(async () => onInit(payloadWith("title")), {
    message: '[nexload-seo] collection "posts" has no top-level field "meta" for freshness',
  });
  assert.deepEqual(started, []);

  const payload = payloadWith("title", "meta");
  await onInit(payload);
  assert.deepEqual(started, [payload]);
});

test("refuses a freshness field that the document does not store", async () => {
  const { onInit } = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: { freshness: ["title"] } },
  })(makeBaseConfig());

  for (const field of [
    { name: "title", type: "text", virtual: true },
    { name: "title", type: "join" },
  ]) {
    await assert.rejects(
      async () => onInit({ collections: { posts: { config: { flattenedFields: [field] } } } }),
      {
        message:
          '[nexload-seo] collection "posts" does not store the field "title", so freshness cannot see its change',
      },
    );
  }
});

test("the search preview asks for a URL only in a collection with a path", () => {
  const { collections } = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: { path: (doc) => `/posts/${doc.slug}` }, media: {} },
  })(makeBaseConfig());
  const asksForUrl = (slug) => {
    const { fields } = collections.find((c) => c.slug === slug);
    const preview = findFieldByName(findFieldByName(fields, "meta").fields, "preview");

    return preview.admin.components.Field.clientProps.hasGenerateURLFn;
  };

  assert.equal(asksForUrl("posts"), true);
  assert.equal(asksForUrl("media"), false);
});

/** The redirects collection that `@payloadcms/plugin-redirects` builds from these options. */
function redirectsCollectionOf(options = {}) {
  return redirectsPlugin({ collections: ["posts"], ...options })(makeBaseConfig()).collections.at(-1);
}

function withRedirects(redirects) {
  return nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    redirects: true,
    collections: { posts: { path: (doc) => `/posts/${doc.slug}` } },
  })(makeBaseConfig({ collections: [...makeBaseConfig().collections, redirects] }));
}

test("a redirect gets a permanent type only if the collection requires one", () => {
  const typeField = (field) => ({ slug: "redirects", fields: [{ name: "type", type: "select", ...field }] });

  assert.equal(readRedirectType(redirectsCollectionOf()), undefined);
  assert.equal(readRedirectType(redirectsCollectionOf({ redirectTypes: ["301", "302"] })), "301");
  assert.equal(readRedirectType(redirectsCollectionOf({ redirectTypes: ["301", "308"] })), "308");
  assert.equal(readRedirectType(typeField({ required: true, options: ["302", "301", "308"] })), "308");
  assert.equal(readRedirectType(typeField({ required: true, options: ["302", "301"] })), "301");
  assert.equal(readRedirectType(typeField({ options: ["302"] })), undefined);
  assert.equal(
    readRedirectType({
      slug: "redirects",
      fields: [{ type: "row", fields: typeField({ required: true, options: ["308"] }).fields }],
    }),
    "308",
  );
  assert.equal(
    readRedirectType(
      redirectsCollectionOf({ redirectTypes: ["302"], redirectTypeFieldOverride: { defaultValue: "302" } }),
    ),
    undefined,
  );
});

test("a redirects collection without a permanent type is refused", () => {
  assert.throws(() => withRedirects(redirectsCollectionOf({ redirectTypes: ["302", "307"] })), {
    message:
      '[nexload-seo] the redirects collection requires "type" but offers neither "308" nor "301"; offer one or set a defaultValue',
  });
});

test("the plugin owns the field seoAutomatic of the redirects collection", () => {
  const redirects = redirectsCollectionOf();

  assert.throws(
    () => withRedirects({ ...redirects, fields: [...redirects.fields, { name: "seoAutomatic", type: "text" }] }),
    { message: '[nexload-seo] collection "redirects" already defines "seoAutomatic"; the SEO plugin owns this field' },
  );

  const field = withRedirects(redirects)
    .collections.find((c) => c.slug === "redirects")
    .fields.find((f) => f.name === "seoAutomatic");

  assert.equal(field.type, "checkbox");
  assert.equal(field.defaultValue, false);
  assert.equal(field.admin.hidden, true);
  assert.equal(field.access.create(), false);
  assert.equal(field.access.update(), false);
});

test("the redirects collection stays as it is without automatic redirects", () => {
  const redirects = redirectsCollectionOf({ redirectTypes: ["302"] });
  const { collections } = nexloadSeo({
    siteUrl: "https://shop.example",
    settingsAccess: { update: () => true },
    collections: { posts: {} },
  })(makeBaseConfig({ collections: [...makeBaseConfig().collections, redirects] }));

  assert.equal(collections.find((c) => c.slug === "redirects"), redirects);
});

test("the hook of the redirects collection runs before the hooks of the app", async () => {
  const appHook = ({ data }) => data;
  const { hooks } = withRedirects({ ...redirectsCollectionOf(), hooks: { beforeValidate: [appHook] } }).collections.find(
    (c) => c.slug === "redirects",
  );

  assert.equal(hooks.beforeValidate.length, 2);
  assert.equal(hooks.beforeValidate[1], appHook);
  assert.deepEqual(await hooks.beforeValidate[0]({ data: { from: "/old/" }, operation: "create" }), { from: "/old" });
  assert.deepEqual(await hooks.beforeValidate[0]({ data: { seoAutomatic: true }, operation: "update" }), {
    seoAutomatic: false,
  });
});
