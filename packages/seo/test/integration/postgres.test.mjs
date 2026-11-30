import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { getPayload } from "payload";

import { createSeoFixtureConfig } from "./fixture.mjs";

const databaseURL = process.env.SEO_POSTGRES_URL;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function releasePoolHandles(payload) {
  for (const client of payload.db?.pool?._clients ?? []) {
    client.connection?.stream?.unref?.();
  }
}

test("Postgres integration", { skip: !databaseURL }, async (t) => {
  process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

  await t.test("a failing redirect write rolls back the rename", async () => {
    const { logger } = createTestLogger();
    const schemaName = `nexload_seo_${Date.now()}_rollback`;

    const config = await createSeoFixtureConfig({
      db: postgresAdapter({
        pool: { connectionString: databaseURL, allowExitOnIdle: true },
        schemaName,
        push: true,
      }),
      logger,
      failRedirectWrites: true,
    });

    const payload = await getPayload({
      key: schemaName,
      config,
    });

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
      await payload.destroy();
      releasePoolHandles(payload);
    }
  });

  await t.test("published A, autosave B, publish B, rename C", async () => {
    const { logger } = createTestLogger();
    const schemaName = `nexload_seo_${Date.now()}_lifecycle`;

    const config = await createSeoFixtureConfig({
      db: postgresAdapter({
        pool: { connectionString: databaseURL, allowExitOnIdle: true },
        schemaName,
        push: true,
      }),
      logger,
    });

    const payload = await getPayload({
      key: schemaName,
      config,
    });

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
    } finally {
      await payload.destroy();
      releasePoolHandles(payload);
    }
  });
});
