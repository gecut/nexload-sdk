import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { getPayload } from "payload";

import { createSeoFixtureConfig } from "./fixture.mjs";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("SQLite integration", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "nexload-seo-sqlite-"));
  const { logger } = createTestLogger();

  const config = await createSeoFixtureConfig({
    db: sqliteAdapter({
      client: { url: `file:${path.join(directory, "db.sqlite")}` },
      transactionOptions: {},
    }),
    logger,
  });

  const payload = await getPayload({
    key: `nexload-seo-sqlite-${Date.now()}`,
    config,
  });

  try {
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
  } finally {
    await payload.destroy();
    await rm(directory, { force: true, recursive: true });
  }
});
