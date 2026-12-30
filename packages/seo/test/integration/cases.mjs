import assert from "node:assert/strict";

import { createLocalReq, restoreVersionOperation } from "payload";

import { createNoRedirectsConfig } from "./fixture.mjs";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The integration cases of the plugin. Each database runs all of them.
 *
 * `open(options?)` boots Payload on an empty database and resolves to `{ payload, close }`. It takes `transactions`
 * (default `true`) and `build` (default `createSeoFixtureConfig`), and hands every other option to `build` next to `db`.
 */
export async function runSeoCases(t, open) {
  const { payload, close } = await open();

  try {
    await t.test("published A, autosave B, publish B, rename C", async () => {
      const created = await payload.create({
        collection: "posts",
        data: {
          title: "A",
          slug: "a",
          content: "Body A",
          _status: "published",
        },
      });

      const initialPublishedAt = created.publishedAt;
      const initialContentUpdatedAt = created.contentUpdatedAt;
      assert.ok(initialPublishedAt);
      assert.equal(initialContentUpdatedAt, initialPublishedAt);

      await sleep(10);
      await payload.update({
        collection: "posts",
        id: created.id,
        data: {
          title: "B",
          slug: "b",
        },
        draft: true,
        autosave: true,
      });

      const afterAutosave = await payload.findByID({
        collection: "posts",
        id: created.id,
        draft: false,
      });

      assert.equal(afterAutosave.slug, "a");
      assert.equal(afterAutosave.publishedAt, initialPublishedAt);
      assert.equal(afterAutosave.contentUpdatedAt, initialContentUpdatedAt);

      const redirectsAfterAutosave = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/a" } },
        depth: 0,
      });
      assert.equal(redirectsAfterAutosave.totalDocs, 0);

      await sleep(10);
      const publishedB = await payload.update({
        collection: "posts",
        id: created.id,
        data: {
          title: "B",
          slug: "b",
          _status: "published",
        },
      });

      assert.equal(publishedB.publishedAt, initialPublishedAt);
      assert.ok(publishedB.contentUpdatedAt > initialContentUpdatedAt);
      const bContentUpdatedAt = publishedB.contentUpdatedAt;

      await sleep(10);
      const renamedC = await payload.update({
        collection: "posts",
        id: created.id,
        data: {
          slug: "c",
          _status: "published",
        },
      });

      assert.equal(renamedC.slug, "c");
      assert.equal(renamedC.publishedAt, initialPublishedAt);
      assert.equal(renamedC.contentUpdatedAt, bContentUpdatedAt);

      const fromA = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/a" } },
        depth: 1,
      });
      const fromB = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/b" } },
        depth: 1,
      });

      assert.equal(fromA.totalDocs, 1);
      assert.equal(fromA.docs[0].to?.type, "reference");
      assert.equal(fromA.docs[0].to?.reference?.relationTo, "posts");
      assert.equal(fromA.docs[0].to?.reference?.value?.id, created.id);
      assert.equal(fromA.docs[0].to?.reference?.value?.slug, "c");

      assert.equal(fromB.totalDocs, 1);
      assert.equal(fromB.docs[0].to?.type, "reference");
      assert.equal(fromB.docs[0].to?.reference?.relationTo, "posts");
      assert.equal(fromB.docs[0].to?.reference?.value?.id, created.id);
      assert.equal(fromB.docs[0].to?.reference?.value?.slug, "c");
    });

    let postId;
    let initialPublishedAt;
    let updatedContentUpdatedAt;

    await t.test("first publish stamps both dates", async () => {
      const created = await payload.create({
        collection: "posts",
        data: {
          title: "A",
          slug: "a",
          content: "Body A",
          _status: "published",
        },
      });

      postId = created.id;
      assert.ok(created.publishedAt, "publishedAt should be set");
      assert.ok(created.contentUpdatedAt, "contentUpdatedAt should be set");
      assert.equal(created.publishedAt, created.contentUpdatedAt);
      initialPublishedAt = created.publishedAt;
    });

    await t.test("autosave leaves public dates", async () => {
      await sleep(10);
      await payload.update({
        collection: "posts",
        id: postId,
        data: {
          title: "B",
        },
        draft: true,
        autosave: true,
      });

      const mainDoc = await payload.findByID({
        collection: "posts",
        id: postId,
        draft: false,
      });

      assert.equal(mainDoc.publishedAt, initialPublishedAt);
      assert.equal(mainDoc.contentUpdatedAt, initialPublishedAt);
    });

    await t.test("publishing a freshness change advances contentUpdatedAt only", async () => {
      await sleep(10);
      const updated = await payload.update({
        collection: "posts",
        id: postId,
        data: {
          title: "B",
          _status: "published",
        },
      });

      assert.equal(updated.publishedAt, initialPublishedAt);
      assert.ok(updated.contentUpdatedAt > initialPublishedAt);
      updatedContentUpdatedAt = updated.contentUpdatedAt;
    });

    await t.test("unrelated public write keeps contentUpdatedAt", async () => {
      await sleep(10);
      const updated = await payload.update({
        collection: "posts",
        id: postId,
        data: {
          meta: {
            description: "SEO description",
          },
          _status: "published",
        },
      });

      assert.equal(updated.publishedAt, initialPublishedAt);
      assert.equal(updated.contentUpdatedAt, updatedContentUpdatedAt);
    });

    await t.test("unpublish then republish keeps publishedAt", async () => {
      await sleep(10);
      await payload.update({
        collection: "posts",
        id: postId,
        data: {
          _status: "draft",
        },
      });

      await sleep(10);
      const republished = await payload.update({
        collection: "posts",
        id: postId,
        data: {
          _status: "published",
        },
      });

      assert.equal(republished.publishedAt, initialPublishedAt);
      assert.ok(republished.contentUpdatedAt > updatedContentUpdatedAt);
    });

    await t.test("input timestamps are ignored", async () => {
      const created = await payload.create({
        collection: "posts",
        data: {
          title: "Input TS",
          slug: "input-ts",
          publishedAt: "2000-01-01T00:00:00.000Z",
          contentUpdatedAt: "2000-01-01T00:00:00.000Z",
          _status: "published",
        },
      });

      assert.notEqual(created.publishedAt, "2000-01-01T00:00:00.000Z");
      assert.notEqual(created.contentUpdatedAt, "2000-01-01T00:00:00.000Z");
    });

    await t.test("collection without drafts stamps on create", async () => {
      const page = await payload.create({
        collection: "pages",
        data: {
          title: "About",
          slug: "about",
        },
      });

      assert.ok(page.publishedAt);
      assert.ok(page.contentUpdatedAt);
      assert.equal(page.publishedAt, page.contentUpdatedAt);
    });

    await t.test("settings update access", async () => {
      const seoUser = await payload.create({
        collection: "users",
        data: {
          email: "seo@shop.example",
          password: "test-password-1234",
          roles: ["seo"],
        },
      });

      const plainUser = await payload.create({
        collection: "users",
        data: {
          email: "plain@shop.example",
          password: "test-password-1234",
          roles: [],
        },
      });

      const updated = await payload.updateGlobal({
        slug: "seo-settings",
        overrideAccess: false,
        user: seoUser,
        data: {
          general: {
            siteName: "x",
          },
        },
      });

      assert.equal(updated.general?.siteName, "x");

      await assert.rejects(
        () =>
          payload.updateGlobal({
            slug: "seo-settings",
            overrideAccess: false,
            user: plainUser,
            data: {
              general: {
                siteName: "y",
              },
            },
          }),
        (err) => err?.name === "Forbidden" || err?.status === 403,
      );
    });

    let redirectPostId;

    await t.test("rename twice gives two one-hop redirects", async () => {
      const created = await payload.create({
        collection: "posts",
        data: {
          title: "Redirect A",
          slug: "redir-a",
          content: "Body",
          _status: "published",
        },
      });
      redirectPostId = created.id;

      await payload.update({
        collection: "posts",
        id: redirectPostId,
        data: {
          slug: "redir-b",
          _status: "published",
        },
      });

      await payload.update({
        collection: "posts",
        id: redirectPostId,
        data: {
          slug: "redir-c",
          _status: "published",
        },
      });

      const fromA = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/redir-a" } },
        depth: 0,
      });
      const fromB = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/redir-b" } },
        depth: 0,
      });

      assert.equal(fromA.totalDocs, 1);
      assert.equal(fromA.docs[0].to?.type, "reference");
      assert.equal(fromA.docs[0].to?.reference?.relationTo, "posts");
      assert.equal(fromA.docs[0].to?.reference?.value, redirectPostId);

      assert.equal(fromB.totalDocs, 1);
      assert.equal(fromB.docs[0].to?.type, "reference");
      assert.equal(fromB.docs[0].to?.reference?.relationTo, "posts");
      assert.equal(fromB.docs[0].to?.reference?.value, redirectPostId);
    });

    await t.test("draft rename writes no redirect", async () => {
      await payload.update({
        collection: "posts",
        id: redirectPostId,
        data: {
          slug: "redir-d",
        },
        draft: true,
        autosave: true,
      });

      const fromC = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/redir-c" } },
        depth: 0,
      });

      assert.equal(fromC.totalDocs, 0);
    });

    await t.test("existing manual redirect is preserved", async () => {
      await payload.create({
        collection: "redirects",
        data: {
          from: "/blog/redir-c",
          to: {
            type: "custom",
            url: "/elsewhere",
          },
        },
      });

      const updated = await payload.update({
        collection: "posts",
        id: redirectPostId,
        data: {
          slug: "redir-e",
          _status: "published",
        },
      });

      assert.equal(updated.slug, "redir-e");

      const fromC = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/redir-c" } },
        depth: 0,
      });

      assert.equal(fromC.totalDocs, 1);
      assert.equal(fromC.docs[0].to?.type, "custom");
      assert.equal(fromC.docs[0].to?.url, "/elsewhere");
    });

    await t.test("unpublish writes no redirect", async () => {
      await payload.update({
        collection: "posts",
        id: redirectPostId,
        data: {
          _status: "draft",
        },
      });

      const fromE = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/redir-e" } },
        depth: 0,
      });

      assert.equal(fromE.totalDocs, 0);
    });

    await t.test("Persian slug key is decoded", async () => {
      const persianPost = await payload.create({
        collection: "posts",
        data: {
          title: "Persian Post",
          slug: "سلام",
          _status: "published",
        },
      });

      await payload.update({
        collection: "posts",
        id: persianPost.id,
        data: {
          slug: "درود",
          _status: "published",
        },
      });

      const fromPersian = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/سلام" } },
        depth: 0,
      });

      assert.equal(fromPersian.totalDocs, 1);
      assert.equal(fromPersian.docs[0].from, "/blog/سلام");
      assert.equal(fromPersian.docs[0].to?.type, "reference");
      assert.equal(fromPersian.docs[0].to?.reference?.relationTo, "posts");
      assert.equal(fromPersian.docs[0].to?.reference?.value, persianPost.id);
    });

    await t.test("select projection update does not write spurious redirect", async () => {
      const post = await payload.create({
        collection: "posts",
        data: {
          title: "T1",
          slug: "s1",
          _status: "published",
        },
      });

      await payload.update({
        collection: "posts",
        id: post.id,
        data: {
          title: "T2",
          _status: "published",
        },
        select: {
          title: true,
        },
      });

      const fromS1 = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/s1" } },
        depth: 0,
      });

      assert.equal(fromS1.totalDocs, 0);
    });

    await t.test("version restore preserves hook context handoff", async () => {
      const post = await payload.create({
        collection: "posts",
        data: {
          title: "Restore 1",
          slug: "r1",
          _status: "published",
        },
      });

      await payload.update({
        collection: "posts",
        id: post.id,
        data: {
          slug: "r2",
          _status: "published",
        },
      });

      const fromR1 = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/r1" } },
        depth: 0,
      });
      assert.equal(fromR1.totalDocs, 1);

      const versions = await payload.findVersions({
        collection: "posts",
        where: {
          parent: { equals: post.id },
          "version.slug": { equals: "r1" },
          "version._status": { equals: "published" },
        },
      });
      assert.ok(versions.docs.length >= 1, "expected a published version for r1");

      await payload.restoreVersion({
        collection: "posts",
        id: versions.docs[0].id,
      });

      const mainDoc = await payload.findByID({
        collection: "posts",
        id: post.id,
        draft: false,
      });

      const fromR2 = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/r2" } },
        depth: 0,
      });

      if (mainDoc.slug === "r1" && mainDoc._status === "published") {
        assert.equal(fromR2.totalDocs, 1);
        assert.equal(fromR2.docs[0].to?.type, "reference");
        assert.equal(fromR2.docs[0].to?.reference?.relationTo, "posts");
        assert.equal(fromR2.docs[0].to?.reference?.value, post.id);
      } else {
        assert.equal(fromR2.totalDocs, 0);
      }
    });

    await t.test("restoreVersionOperation with draft: true leaves main doc contentUpdatedAt unchanged", async () => {
      const post = await payload.create({
        collection: "posts",
        data: {
          title: "Restore Draft 1",
          slug: "rd-1",
          _status: "published",
        },
      });

      const publishedVersions = await payload.findVersions({
        collection: "posts",
        where: {
          parent: { equals: post.id },
          "version._status": { equals: "published" },
        },
        sort: "-updatedAt",
        limit: 1,
      });
      assert.equal(publishedVersions.docs.length, 1);
      const publishedVersionId = publishedVersions.docs[0].id;

      await sleep(10);
      const unpublished = await payload.update({
        collection: "posts",
        id: post.id,
        draft: false,
        data: {
          _status: "draft",
        },
      });
      assert.equal(unpublished._status, "draft");
      assert.equal(unpublished.contentUpdatedAt, post.contentUpdatedAt);

      await sleep(10);
      const req = await createLocalReq({}, payload);
      await restoreVersionOperation({
        collection: payload.collections.posts,
        id: publishedVersionId,
        draft: true,
        overrideAccess: true,
        req,
      });

      const mainDoc = await payload.findByID({
        collection: "posts",
        id: post.id,
        draft: false,
      });
      assert.equal(mainDoc._status, "draft");
      assert.equal(mainDoc.contentUpdatedAt, post.contentUpdatedAt);
    });

    await t.test("freshness sees field-level beforeChange mutations", async () => {
      const article = await payload.create({
        collection: "articles",
        data: {
          title: "One",
          _status: "published",
        },
      });

      assert.equal(article.slug, "one");
      const firstUpdatedAt = article.contentUpdatedAt;
      assert.ok(firstUpdatedAt);

      await sleep(10);
      const updated = await payload.update({
        collection: "articles",
        id: article.id,
        data: {
          title: "Two",
          _status: "published",
        },
      });

      assert.equal(updated.slug, "two");
      assert.ok(updated.contentUpdatedAt > firstUpdatedAt);
    });

    await t.test("freshness sees async field-level beforeChange mutations on persisted doc", async () => {
      const article = await payload.create({
        collection: "articles",
        data: {
          title: "One",
          _status: "published",
        },
      });

      assert.equal(article.slug, "one");
      const firstUpdatedAt = article.contentUpdatedAt;
      assert.ok(firstUpdatedAt);

      await sleep(10);
      await payload.update({
        collection: "articles",
        id: article.id,
        data: {
          title: "Two",
          _status: "published",
        },
      });

      const persisted = await payload.findByID({
        collection: "articles",
        id: article.id,
        draft: false,
      });

      assert.equal(persisted.slug, "two");
      assert.ok(persisted.contentUpdatedAt > firstUpdatedAt);
    });

    await t.test("trashing a page preserves dates and writes no redirect", async () => {
      const page = await payload.create({
        collection: "pages",
        data: {
          title: "Trash Page",
          slug: "trash-me",
        },
      });

      const trashed = await payload.update({
        collection: "pages",
        id: page.id,
        data: {
          deletedAt: new Date().toISOString(),
        },
      });

      assert.equal(trashed.publishedAt, page.publishedAt);
      assert.equal(trashed.contentUpdatedAt, page.contentUpdatedAt);
      assert.ok(trashed.deletedAt);

      const redirects = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/trash-me" } },
        depth: 0,
      });

      assert.equal(redirects.totalDocs, 0);
    });

    await t.test("freshness-changing publish updates latest version contentUpdatedAt", async () => {
      const post = await payload.create({
        collection: "posts",
        data: {
          title: "Version Freshness 1",
          slug: "vf-1",
          _status: "published",
        },
      });

      await sleep(10);
      const updated = await payload.update({
        collection: "posts",
        id: post.id,
        data: {
          title: "Version Freshness 2",
          _status: "published",
        },
      });

      assert.ok(updated.contentUpdatedAt > post.contentUpdatedAt);

      const versions = await payload.findVersions({
        collection: "posts",
        where: { parent: { equals: post.id } },
        sort: "-updatedAt",
        limit: 1,
      });

      assert.equal(versions.docs.length, 1);
      assert.equal(versions.docs[0].version.contentUpdatedAt, updated.contentUpdatedAt);
    });

    await t.test("afterChange respects select when setting contentUpdatedAt", async () => {
      const post = await payload.create({
        collection: "posts",
        data: {
          title: "Select 1",
          slug: "sel-1",
          _status: "published",
        },
      });

      await sleep(10);
      const updated = await payload.update({
        collection: "posts",
        id: post.id,
        data: {
          title: "Select 2",
          _status: "published",
        },
        select: {
          title: true,
        },
      });

      assert.equal("contentUpdatedAt" in updated, false);

      const persisted = await payload.findByID({
        collection: "posts",
        id: post.id,
        draft: false,
      });

      assert.ok(persisted.contentUpdatedAt > post.contentUpdatedAt);
    });

    await t.test(
      "non-draft collection compares stored values (ignores afterRead) for redirects and freshness",
      async () => {
        const page = await payload.create({
          collection: "pages",
          data: {
            title: "Stored One",
            slug: "stored-one",
          },
        });

        await sleep(10);
        const updated = await payload.update({
          collection: "pages",
          id: page.id,
          data: {
            title: "Stored Two",
            slug: "stored-one",
          },
        });

        assert.equal(updated.contentUpdatedAt, page.contentUpdatedAt);

        const redirects = await payload.find({
          collection: "redirects",
          where: {
            or: [
              { from: { equals: "/stored-one" } },
              { from: { equals: "/STORED-ONE" } },
            ],
          },
          depth: 0,
        });

        assert.equal(redirects.totalDocs, 0);
      },
    );

    await t.test(
      "never redirects from a trashed path when restoring with a new slug",
      async () => {
        const page = await payload.create({
          collection: "pages",
          data: {
            title: "Trash Restore",
            slug: "t1",
          },
        });

        await payload.update({
          collection: "pages",
          id: page.id,
          data: {
            deletedAt: new Date().toISOString(),
          },
        });

        await payload.update({
          collection: "pages",
          id: page.id,
          trash: true,
          data: {
            deletedAt: null,
            slug: "t2",
          },
        });

        const redirects = await payload.find({
          collection: "redirects",
          where: { from: { equals: "/t1" } },
          depth: 0,
        });

        assert.equal(redirects.totalDocs, 0);
      },
    );
  } finally {
    await close();
  }

  await t.test("a failing redirect write rolls back the rename", async () => {
    const { payload, close } = await open({ failRedirectWrites: true });

    try {
      const created = await payload.create({
        collection: "posts",
        data: {
          title: "A",
          slug: "a",
          content: "Body A",
          _status: "published",
        },
      });

      await assert.rejects(
        () =>
          payload.update({
            collection: "posts",
            id: created.id,
            data: {
              slug: "b",
              _status: "published",
            },
          }),
        /Simulated redirect write failure/,
      );

      const mainDoc = await payload.findByID({
        collection: "posts",
        id: created.id,
        draft: false,
      });

      assert.equal(mainDoc.slug, "a");

      const redirects = await payload.find({
        collection: "redirects",
        where: { from: { equals: "/blog/a" } },
        depth: 0,
      });

      assert.equal(redirects.totalDocs, 0);
    } finally {
      await close();
    }
  });

  await t.test("path callback is not called when redirects are disabled or write is not public-update", async () => {
    let pathCalls = 0;

    const { payload, close } = await open({
      build: createNoRedirectsConfig,
      path: (doc) => {
        pathCalls += 1;
        if (!doc.slug) {
          throw new Error("slug is required for path");
        }
        return `/posts/${doc.slug}`;
      },
    });

    try {
      const published = await payload.create({
        collection: "posts",
        data: {
          title: "Published",
          slug: "pub-1",
          _status: "published",
        },
      });

      const draft = await payload.update({
        collection: "posts",
        id: published.id,
        data: {
          title: "Draft without slug",
          slug: null,
          _status: "draft",
        },
        draft: true,
      });

      assert.equal(draft.title, "Draft without slug");
      assert.equal(pathCalls, 0);
    } finally {
      await close();
    }
  });

  await t.test("automatic redirects reject public-update when database transactions are disabled", async () => {
    const { payload, close } = await open({ transactions: false });

    try {
      const created = await payload.create({
        collection: "posts",
        data: {
          title: "NoTx",
          slug: "x1",
          content: "Body",
          _status: "published",
        },
      });

      assert.equal(created.slug, "x1");

      await assert.rejects(
        () =>
          payload.update({
            collection: "posts",
            id: created.id,
            data: {
              slug: "x2",
              _status: "published",
            },
          }),
        (err) =>
          err instanceof Error &&
          err.message ===
            "[nexload-seo] automatic redirects require database transactions; enable them on the database adapter",
      );

      const stored = await payload.findByID({
        collection: "posts",
        id: created.id,
        draft: false,
      });

      assert.equal(stored.slug, "x1");

      // A public edit that keeps the path writes no redirect, so it needs no transaction.
      const retitled = await payload.update({
        collection: "posts",
        id: created.id,
        data: {
          title: "NoTx retitled",
          _status: "published",
        },
      });

      assert.equal(retitled.title, "NoTx retitled");
      assert.equal(retitled.slug, "x1");
    } finally {
      await close();
    }
  });
}
