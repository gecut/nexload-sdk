import assert from "node:assert/strict";

import { captureLogs } from "@nexload-sdk/logger/testing";
import { createLocalReq, restoreVersionOperation, ValidationError } from "payload";

import { toRedirectKey } from "../../dist/index.js";
import { createFreshnessConfig, createNoRedirectsConfig } from "./fixture.mjs";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The entries that the publication hooks keep on a request. */
function handoffsOf(req) {
  return Object.keys(req.context).filter((key) => key.startsWith("nexload-seo:"));
}

/** Runs `write` and returns the arguments of each call of these methods of the database adapter for posts. */
async function recordCalls(payload, methods, write) {
  const calls = Object.fromEntries(methods.map((method) => [method, []]));
  const originals = methods.map((method) => [method, payload.db[method]]);

  for (const [method, original] of originals) {
    payload.db[method] = function record(args) {
      if (args.collection === "posts") {
        calls[method].push(args);
      }
      return original.call(this, args);
    };
  }

  try {
    await write();
  } finally {
    for (const [method, original] of originals) {
      payload.db[method] = original;
    }
  }

  return calls;
}

function publishPost(payload, slug) {
  return payload.create({ collection: "posts", data: { title: slug, slug, _status: "published" } });
}

/** Publishes the post under a new slug and returns what the plugin logged about redirects. */
async function renamePost(payload, id, slug) {
  const { entries, restore } = captureLogs();

  try {
    await payload.update({ collection: "posts", id, data: { slug, _status: "published" } });
  } finally {
    restore();
  }

  return entries
    .filter(({ event }) => event?.startsWith("seo.redirect."))
    .map(({ level, event, reason, from }) => ({ level, event, from, ...(reason ? { reason } : {}) }));
}

/** The only redirect from this path, with the id of its target. */
async function redirectFrom(payload, from) {
  const { docs } = await payload.find({ collection: "redirects", where: { from: { equals: from } }, depth: 0 });

  assert.equal(docs.length, 1, `redirects from ${from}`);
  return { ...docs[0], target: docs[0].to?.reference?.value };
}

/** What the endpoint of the search preview answers to a signed-in user. */
async function generateUrl(payload, user, body) {
  const { handler } = payload.config.endpoints.find(({ path }) => path === "/plugin-seo/generate-url");
  const req = await createLocalReq({ user }, payload);
  const response = await handler(Object.assign(req, { json: async () => body }));

  assert.equal(response.status, 200);
  return response.json();
}

/**
 * Clears both dates in the row and in all its versions, without a hook. That is the state of a document that is older
 * than the plugin.
 */
async function undate(payload, collection, id) {
  const none = { publishedAt: null, contentUpdatedAt: null };

  await payload.db.updateOne({ collection, id, data: { ...none, updatedAt: null } });

  if (!payload.collections[collection].config.versions) {
    return;
  }

  const { docs } = await payload.db.findVersions({ collection, where: { parent: { equals: id } }, pagination: false });

  for (const { id: versionId, version } of docs) {
    await payload.db.updateVersion({
      collection,
      id: versionId,
      versionData: { version: { ...version, ...none } },
    });
  }
}

/** The script of the docs that fills `publishedAt` of the published posts that have none. */
async function backfillPublishedAt(payload, originalDate) {
  for (;;) {
    const { docs } = await payload.find({
      collection: "posts",
      where: { and: [{ publishedAt: { exists: false } }, { _status: { equals: "published" } }] },
      depth: 0,
      limit: 100,
      overrideAccess: true,
    });
    if (docs.length === 0) break;
    for (const post of docs) {
      await payload.db.updateOne({
        collection: "posts",
        id: post.id,
        // `updatedAt: null` keeps the stored value. Without it, the database sets the current time.
        data: { publishedAt: originalDate(post), updatedAt: null },
        returning: false,
      });
    }
  }
}

/** The script of the docs that stores `from` of older redirects as the key of the lookup. */
async function normalizeRedirects(payload) {
  const { docs } = await payload.find({
    collection: "redirects",
    // A save makes a row a manual one, so leave out the rows that the plugin has marked. They have the key already.
    where: { seoAutomatic: { not_equals: true } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
  });
  const refused = [];

  for (const { id, from, updatedAt } of docs) {
    // `payload.update` starts from the newest version, so a pending draft would replace the live row.
    const newest = await payload.findByID({ collection: "redirects", id, draft: true, depth: 0, overrideAccess: true });
    if (newest.updatedAt !== updatedAt) {
      refused.push({ id, from, reason: "The row has a pending draft" });
      continue;
    }
    try {
      await payload.update({ collection: "redirects", id, data: { from }, depth: 0, overrideAccess: true });
    } catch (err) {
      // A second row with the same key, or a row whose page is gone. Change or delete it by hand.
      if (!(err instanceof ValidationError)) throw err;
      refused.push({ id, from, reason: err.message });
    }
  }

  return refused;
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

    const IMPORTED = "2019-03-01T00:00:00.000Z";
    const dates = ({ publishedAt, contentUpdatedAt }) => ({ publishedAt, contentUpdatedAt });
    const editor = await payload.create({
      collection: "users",
      data: { email: "editor@shop.example", password: "test-password-1234", roles: [] },
    });
    const asEditor = { overrideAccess: false, user: { ...editor, collection: "users" } };

    await t.test("input timestamps of a caller without overrideAccess are ignored", async () => {
      const before = new Date().toISOString();
      const created = await payload.create({
        collection: "posts",
        ...asEditor,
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
      assert.ok(created.publishedAt >= before);
      assert.equal(created.contentUpdatedAt, created.publishedAt);

      const updated = await payload.update({
        collection: "posts",
        id: created.id,
        ...asEditor,
        data: { publishedAt: IMPORTED, contentUpdatedAt: IMPORTED, _status: "published" },
      });

      assert.deepEqual(dates(updated), dates(created));
    });

    await t.test("a trusted create keeps the date of an imported document", async () => {
      const created = await payload.create({
        collection: "posts",
        data: { title: "Imported", slug: "imported", publishedAt: IMPORTED, _status: "published" },
      });

      assert.deepEqual(dates(created), { publishedAt: IMPORTED, contentUpdatedAt: IMPORTED });

      const page = await payload.create({
        collection: "pages",
        data: { title: "Imported", slug: "imported-page", publishedAt: new Date(IMPORTED) },
      });

      assert.deepEqual(dates(page), { publishedAt: IMPORTED, contentUpdatedAt: IMPORTED });
    });

    await t.test("an invalid date of a trusted create is refused", async () => {
      await assert.rejects(
        () =>
          payload.create({
            collection: "posts",
            data: { title: "Invalid", slug: "invalid-date", publishedAt: "no date", _status: "published" },
          }),
        (err) => err?.name === "ValidationError" && err.data?.errors?.[0]?.path === "publishedAt",
      );
    });

    await t.test("an imported draft keeps its date when a user publishes it", async () => {
      const draft = await payload.create({
        collection: "posts",
        draft: true,
        data: { title: "Imported draft", slug: "imported-draft", publishedAt: IMPORTED },
      });

      assert.deepEqual(dates(draft), { publishedAt: IMPORTED, contentUpdatedAt: null });

      const published = await payload.update({
        collection: "posts",
        id: draft.id,
        ...asEditor,
        data: { _status: "published" },
      });

      assert.deepEqual(dates(published), { publishedAt: IMPORTED, contentUpdatedAt: IMPORTED });
    });

    await t.test("an older published document gets its createdAt at the next public save", async () => {
      const post = await payload.create({
        collection: "posts",
        data: { title: "Older", slug: "older", _status: "published" },
      });
      await undate(payload, "posts", post.id);
      await sleep(10);

      // `contentUpdatedAt` stays empty until a freshness field changes.
      const saved = await payload.update({
        collection: "posts",
        id: post.id,
        ...asEditor,
        data: { meta: { description: "Older" }, _status: "published" },
      });

      assert.deepEqual(dates(saved), { publishedAt: post.createdAt, contentUpdatedAt: null });

      const page = await payload.create({ collection: "pages", data: { title: "Older", slug: "older-page" } });
      await undate(payload, "pages", page.id);
      await sleep(10);

      const savedPage = await payload.update({
        collection: "pages",
        id: page.id,
        ...asEditor,
        data: { title: "Older page" },
      });

      assert.equal(savedPage.publishedAt, page.createdAt);
    });

    await t.test("a trusted update dates an older document once", async () => {
      const post = await payload.create({
        collection: "posts",
        data: { title: "Given", slug: "given", _status: "published" },
      });
      await undate(payload, "posts", post.id);

      const given = await payload.update({
        collection: "posts",
        id: post.id,
        data: { publishedAt: IMPORTED, _status: "published" },
      });
      assert.equal(given.publishedAt, IMPORTED);

      const again = await payload.update({
        collection: "posts",
        id: post.id,
        data: { publishedAt: "2020-01-01T00:00:00.000Z", _status: "published" },
      });
      assert.equal(again.publishedAt, IMPORTED);
    });

    await t.test("a copy of a published document starts without dates", async () => {
      const original = await payload.create({
        collection: "posts",
        data: { title: "Original", slug: "original", publishedAt: IMPORTED, _status: "published" },
      });

      for (const caller of [{}, asEditor]) {
        const copy = await payload.duplicate({ collection: "posts", id: original.id, draft: true, ...caller });

        assert.equal(copy._status, "draft");
        assert.deepEqual(dates(copy), { publishedAt: null, contentUpdatedAt: null });

        const before = new Date().toISOString();
        const published = await payload.update({
          collection: "posts",
          id: copy.id,
          data: { slug: `copy-${copy.id}`, _status: "published" },
        });

        assert.ok(published.publishedAt >= before);
        assert.equal(published.contentUpdatedAt, published.publishedAt);
      }
    });

    await t.test("the backfill script dates only published posts without a date", async () => {
      const create = (slug, data = { _status: "published" }) =>
        payload.create({ collection: "posts", draft: data._status !== "published", data: { title: slug, slug, ...data } });
      const older = await create("bf-older");
      const pending = await create("bf-pending");
      const draft = await create("bf-draft", { _status: "draft" });
      const datedPost = await create("bf-dated");

      await payload.update({
        collection: "posts",
        id: pending.id,
        data: { title: "Pending title" },
        draft: true,
      });
      await undate(payload, "posts", older.id);
      await undate(payload, "posts", pending.id);

      const read = (id, draft = false) => payload.findByID({ collection: "posts", id, draft, depth: 0 });
      const all = [older, pending, draft, datedPost];
      const rowsBefore = await Promise.all(all.map(({ id }) => read(id)));
      const pendingBefore = await read(pending.id, true);
      assert.equal(pendingBefore.title, "Pending title");
      assert.equal(pendingBefore._status, "draft");

      await sleep(10);
      const oldSystem = { [older.id]: IMPORTED };
      await backfillPublishedAt(payload, (post) => oldSystem[post.id] ?? post.createdAt);

      assert.deepEqual(await Promise.all(all.map(({ id }) => read(id))), [
        { ...rowsBefore[0], publishedAt: IMPORTED },
        { ...rowsBefore[1], publishedAt: pending.createdAt },
        rowsBefore[2],
        rowsBefore[3],
      ]);
      assert.deepEqual(await read(pending.id, true), pendingBefore);

      const saved = await payload.update({
        collection: "posts",
        id: older.id,
        ...asEditor,
        data: { title: "bf-older 2", _status: "published" },
      });
      assert.equal(saved.publishedAt, IMPORTED);
    });

    await t.test("an older document that is unpublished, edited and published again has a new contentUpdatedAt", async () => {
      const create = (slug) =>
        payload.create({ collection: "posts", data: { title: slug, slug, content: "Old", _status: "published" } });
      const older = await create("rp-older");
      const backfilled = await create("rp-backfilled");

      await undate(payload, "posts", older.id);
      await undate(payload, "posts", backfilled.id);
      await payload.db.updateOne({
        collection: "posts",
        id: backfilled.id,
        data: { publishedAt: IMPORTED, updatedAt: null },
      });

      const unpublished = await payload.update({
        collection: "posts",
        where: { id: { in: [older.id, backfilled.id] } },
        ...asEditor,
        data: { _status: "draft" },
      });
      assert.equal(unpublished.docs.length, 2);

      for (const [id, publishedAt] of [
        [older.id, older.createdAt],
        [backfilled.id, IMPORTED],
      ]) {
        const result = unpublished.docs.find((doc) => doc.id === id);
        const row = await payload.findByID({ collection: "posts", id, depth: 0 });

        assert.equal(row._status, "draft");
        assert.deepEqual(dates(row), { publishedAt, contentUpdatedAt: publishedAt });
        assert.deepEqual(dates(result), dates(row));
        assert.equal(row.updatedAt, result.updatedAt);

        await payload.update({ collection: "posts", id, ...asEditor, draft: true, data: { content: "New" } });
        await sleep(10);

        const before = new Date().toISOString();
        const republished = await payload.update({
          collection: "posts",
          id,
          ...asEditor,
          data: { title: "New title", _status: "published" },
        });

        assert.equal(republished.content, "New");
        assert.equal(republished.publishedAt, publishedAt);
        assert.ok(republished.contentUpdatedAt >= before, `${republished.contentUpdatedAt} is before the publish`);
      }
    });

    await t.test("a draft over an older published document leaves the row alone until it is published", async () => {
      const post = await payload.create({
        collection: "posts",
        data: { title: "Pending", slug: "pending-older", content: "Old", _status: "published" },
      });
      await undate(payload, "posts", post.id);
      const read = () => payload.findByID({ collection: "posts", id: post.id, depth: 0 });
      const rowBefore = await read();

      await payload.update({
        collection: "posts",
        id: post.id,
        ...asEditor,
        draft: true,
        data: { content: "New" },
      });
      assert.deepEqual(await read(), rowBefore);
      await sleep(10);

      const before = new Date().toISOString();
      const published = await payload.update({
        collection: "posts",
        id: post.id,
        ...asEditor,
        data: { _status: "published" },
      });

      assert.equal(published.content, "New");
      assert.equal(published.publishedAt, post.createdAt);
      assert.ok(published.contentUpdatedAt >= before, `${published.contentUpdatedAt} is before the publish`);
    });

    await t.test("a wrong stored date is corrected by a direct write only", async () => {
      const post = await payload.create({
        collection: "posts",
        data: { title: "Import time", slug: "import-time", _status: "published" },
      });
      const save = (data) =>
        payload.update({ collection: "posts", id: post.id, data: { ...data, _status: "published" } });

      assert.equal((await save({ publishedAt: IMPORTED })).publishedAt, post.publishedAt);

      await payload.db.updateOne({
        collection: "posts",
        id: post.id,
        data: { publishedAt: IMPORTED, contentUpdatedAt: IMPORTED, updatedAt: null },
      });

      assert.deepEqual(dates(await save({})), { publishedAt: IMPORTED, contentUpdatedAt: IMPORTED });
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

    await t.test("a redirect of an editor is found with the key of the lookup", async () => {
      const to = { type: "custom", url: "/shop" };
      const row = await payload.create({ collection: "redirects", ...asEditor, data: { from: "/typed-old/", to } });

      assert.equal(row.from, toRedirectKey("/typed-old"));

      await assert.rejects(
        () => payload.create({ collection: "redirects", ...asEditor, data: { from: "/typed-old", to } }),
        (err) => err?.name === "ValidationError" && err.data?.errors?.[0]?.path === "from",
      );
      await assert.rejects(
        () => payload.create({ collection: "redirects", ...asEditor, data: { from: "  ", to } }),
        (err) => err?.name === "ValidationError" && err.data?.errors?.[0]?.path === "from",
      );

      // An update without `from` keeps it.
      await payload.update({
        collection: "redirects",
        id: row.id,
        ...asEditor,
        data: { to: { type: "custom", url: "/shop/new" } },
      });
      const saved = await redirectFrom(payload, "/typed-old");
      assert.equal(saved.to.url, "/shop/new");
    });

    await t.test("a rename from a path with an encoded # or ? redirects that path only", async () => {
      for (const [slug, cut] of [["c%23", "c"], ["q%3F", "q"]]) {
        const from = toRedirectKey(`/blog/${slug}`);

        for (const event of ["seo.redirect.written", "seo.redirect.replaced"]) {
          const post = await publishPost(payload, slug);
          const reason = event === "seo.redirect.replaced" ? { reason: "path-reused" } : {};

          assert.deepEqual(await renamePost(payload, post.id, `${cut}-${post.id}`), [
            { level: "info", event, from, ...reason },
          ]);
          assert.equal((await redirectFrom(payload, from)).target, post.id);
        }

        const { totalDocs } = await payload.count({
          collection: "redirects",
          where: { from: { equals: `/blog/${cut}` } },
        });
        assert.equal(totalDocs, 0);
      }
    });

    await t.test("a redirect from a path with an encoded ? keeps its path when it is saved again", async () => {
      const row = await payload.create({
        collection: "redirects",
        ...asEditor,
        data: { from: "/x%3Fy", to: { type: "custom", url: "/shop" } },
      });
      assert.equal(row.from, toRedirectKey("/x%3Fy"));

      // The admin sends the whole form.
      for (const url of ["/shop/1", "/shop/2"]) {
        const saved = await payload.update({
          collection: "redirects",
          id: row.id,
          ...asEditor,
          data: { from: (await redirectFrom(payload, row.from)).from, to: { type: "custom", url } },
        });
        assert.equal(saved.from, row.from);
      }
    });

    await t.test("the script for older redirects stores the lookup key and names the rows that it cannot save", async () => {
      const to = { type: "custom", url: "/shop" };
      // The state of a row from before the mark: no hook ran, and the new column is empty.
      const storeOld = (from, target = to) =>
        payload.db.create({ collection: "redirects", data: { from, to: target, seoAutomatic: null } });
      const post = await publishPost(payload, "script-1");
      const lost = await publishPost(payload, "script-lost");

      await renamePost(payload, post.id, "script-2");
      const plain = await storeOld("/script-typed/");
      const twin = await storeOld("/script-typed//");
      const literal = await storeOld("/script-typed-2?x");
      const pathless = await storeOld("/?p=12");
      const spaced = await storeOld("/script-typed-3 ");
      const orphan = await storeOld("/script-orphan/", {
        type: "reference",
        reference: { relationTo: "posts", value: lost.id },
      });
      await payload.delete({ collection: "posts", id: lost.id });

      // A person looks at these rows before the script saves them.
      const { docs } = await payload.find({ collection: "redirects", depth: 0, pagination: false, overrideAccess: true });
      const toCheck = docs.filter(({ from }) => /[?#]|\s$/.test(from));
      assert.deepEqual(new Set(toCheck.map(({ id }) => id)), new Set([literal.id, pathless.id, spaced.id]));

      const refused = await normalizeRedirects(payload);
      const fromOf = async ({ id }) =>
        (await payload.findByID({ collection: "redirects", id, depth: 0 })).from;
      const typed = [await fromOf(plain), await fromOf(twin)];

      // One of the two gets the key. The unique `from` refuses the other one.
      assert.equal(typed.filter((from) => from === "/script-typed").length, 1);
      assert.equal(await fromOf(literal), "/script-typed-2");
      assert.equal(await fromOf(spaced), "/script-typed-3");
      // It has no path to keep, and it must not become a redirect from the home page.
      assert.equal(await fromOf(pathless), "/?p=12");
      assert.deepEqual(
        new Set(refused.map(({ from }) => from)),
        new Set([typed.find((from) => from !== "/script-typed"), await fromOf(orphan)]),
      );
      // A save makes a row a manual one, so the script leaves the rows of the plugin alone.
      assert.equal((await redirectFrom(payload, "/blog/script-1")).seoAutomatic, true);
    });

    await t.test("a user cannot mark a redirect as automatic", async () => {
      const row = await payload.create({
        collection: "redirects",
        ...asEditor,
        data: { from: "/marked", to: { type: "custom", url: "/shop" }, seoAutomatic: true },
      });
      assert.equal(row.seoAutomatic, false);

      const updated = await payload.update({
        collection: "redirects",
        id: row.id,
        data: { seoAutomatic: true },
      });
      assert.equal(updated.seoAutomatic, false);
    });

    await t.test("a copy of an automatic redirect is a manual one", async () => {
      const post = await publishPost(payload, "copied-1");
      await renamePost(payload, post.id, "copied-2");
      const row = await redirectFrom(payload, "/blog/copied-1");
      assert.equal(row.seoAutomatic, true);

      const copy = await payload.duplicate({ collection: "redirects", id: row.id, data: { from: "/blog/copied-0" } });
      assert.equal(copy.from, "/blog/copied-0");
      assert.equal(copy.seoAutomatic, false);
    });

    await t.test("a reused path redirects to the page that had it last", async () => {
      const first = await publishPost(payload, "reused");
      assert.deepEqual(await renamePost(payload, first.id, "reused-first"), [
        { level: "info", event: "seo.redirect.written", from: "/blog/reused" },
      ]);

      const second = await publishPost(payload, "reused");
      assert.deepEqual(await renamePost(payload, second.id, "reused-second"), [
        { level: "info", event: "seo.redirect.replaced", from: "/blog/reused", reason: "path-reused" },
      ]);

      const row = await redirectFrom(payload, "/blog/reused");
      assert.equal(row.target, second.id);
      assert.equal(row.seoAutomatic, true);
    });

    await t.test("a redirect to a deleted page gives way to the page that had the path last", async () => {
      const first = await publishPost(payload, "gone");
      await payload.create({
        collection: "redirects",
        ...asEditor,
        data: { from: "/blog/gone", to: { type: "reference", reference: { relationTo: "posts", value: first.id } } },
      });
      await payload.update({ collection: "posts", id: first.id, data: { slug: "gone-first", _status: "published" } });
      const second = await publishPost(payload, "gone");
      await payload.delete({ collection: "posts", id: first.id });

      assert.deepEqual(await renamePost(payload, second.id, "gone-second"), [
        { level: "info", event: "seo.redirect.replaced", from: "/blog/gone", reason: "target-missing" },
      ]);
      assert.equal((await redirectFrom(payload, "/blog/gone")).target, second.id);
    });

    await t.test("a page that takes its path back and leaves it again keeps its redirect", async () => {
      const post = await publishPost(payload, "back");
      await renamePost(payload, post.id, "back-2");
      const { id } = await redirectFrom(payload, "/blog/back");
      await renamePost(payload, post.id, "back");

      assert.deepEqual(await renamePost(payload, post.id, "back-3"), [
        { level: "info", event: "seo.redirect.preserved", from: "/blog/back" },
      ]);
      const row = await redirectFrom(payload, "/blog/back");
      assert.equal(row.id, id);
      assert.equal(row.target, post.id);
    });

    await t.test("a manual redirect to another page is kept with a warning", async () => {
      const kept = [
        { level: "warn", event: "seo.redirect.preserved", from: "/blog/manual", reason: "other-document" },
      ];
      const target = await publishPost(payload, "manual-target");
      await payload.create({
        collection: "redirects",
        ...asEditor,
        data: { from: "/blog/manual", to: { type: "reference", reference: { relationTo: "posts", value: target.id } } },
      });

      const post = await publishPost(payload, "manual");
      assert.deepEqual(await renamePost(payload, post.id, "manual-2"), kept);
      assert.equal((await redirectFrom(payload, "/blog/manual")).target, target.id);

      // A page in the trash can come back, so it is still a target.
      const page = await payload.create({ collection: "pages", data: { title: "Trashed", slug: "trashed-target" } });
      const { id } = await redirectFrom(payload, "/blog/manual");
      await payload.update({
        collection: "redirects",
        id,
        ...asEditor,
        data: { to: { type: "reference", reference: { relationTo: "pages", value: page.id } } },
      });
      await payload.update({ collection: "pages", id: page.id, data: { deletedAt: new Date().toISOString() } });

      const next = await publishPost(payload, "manual");
      assert.deepEqual(await renamePost(payload, next.id, "manual-3"), kept);
      assert.equal((await redirectFrom(payload, "/blog/manual")).target, page.id);
    });

    await t.test("an automatic redirect that an editor saved is a manual one", async () => {
      const first = await publishPost(payload, "adopted");
      await renamePost(payload, first.id, "adopted-first");
      const { id, seoAutomatic } = await redirectFrom(payload, "/blog/adopted");
      assert.equal(seoAutomatic, true);

      const target = await publishPost(payload, "adopted-target");
      const saved = await payload.update({
        collection: "redirects",
        id,
        ...asEditor,
        data: { to: { type: "reference", reference: { relationTo: "posts", value: target.id } } },
      });
      assert.equal(saved.seoAutomatic, false);

      const second = await publishPost(payload, "adopted");
      assert.deepEqual(await renamePost(payload, second.id, "adopted-second"), [
        { level: "warn", event: "seo.redirect.preserved", from: "/blog/adopted", reason: "other-document" },
      ]);
      assert.equal((await redirectFrom(payload, "/blog/adopted")).target, target.id);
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

    await t.test("refused public updates on one request keep no field value", async () => {
      const post = await payload.create({
        collection: "posts",
        data: { title: "Large", slug: "large", content: "public-text ".repeat(17_000), _status: "published" },
      });
      const req = await createLocalReq({}, payload);

      for (let i = 0; i < 30; i += 1) {
        await assert.rejects(
          payload.update({
            collection: "posts",
            id: post.id,
            data: { content: "refused-text ".repeat(16_000), code: "bad", _status: "published" },
            req,
          }),
          { name: "ValidationError" },
        );
      }

      const kept = JSON.stringify(req.context);

      assert.ok(kept.length < 30_000, `${kept.length} characters are left`);
      assert.doesNotMatch(kept, /public-text|refused-text/);

      // The entries that are left do not reach a later write of the same request.
      await sleep(10);
      const saved = await payload.update({
        collection: "posts",
        id: post.id,
        data: { code: "good", _status: "published" },
        req,
      });
      assert.equal(saved.contentUpdatedAt, post.contentUpdatedAt);

      const changed = await payload.update({
        collection: "posts",
        id: post.id,
        data: { content: "Short", _status: "published" },
        req,
      });
      assert.ok(changed.contentUpdatedAt > post.contentUpdatedAt);
    });

    await t.test("refused draft saves on one request leave no entry", async () => {
      const post = await payload.create({
        collection: "posts",
        data: { title: "Refused draft", slug: "refused-draft", _status: "published" },
      });
      const req = await createLocalReq({}, payload);

      for (let i = 0; i < 30; i += 1) {
        await assert.rejects(
          payload.update({ collection: "posts", id: post.id, data: { code: "refused" }, draft: true, req }),
          /Simulated field hook failure/,
        );
      }

      assert.deepEqual(handoffsOf(req), []);
    });

    await t.test("a bulk update moves the date of each post and leaves no entry", async () => {
      const posts = [];

      for (const slug of ["bulk-1", "bulk-2", "bulk-3"]) {
        posts.push(
          await payload.create({ collection: "posts", data: { title: slug, slug, _status: "published" } }),
        );
      }

      const req = await createLocalReq({}, payload);
      await sleep(10);
      const { docs, errors } = await payload.update({
        collection: "posts",
        where: { id: { in: posts.map(({ id }) => id) } },
        data: { content: "Changed together", _status: "published" },
        req,
      });

      assert.deepEqual(errors, []);
      assert.equal(docs.length, 3);

      for (const post of posts) {
        const row = await payload.findByID({ collection: "posts", id: post.id, depth: 0 });

        assert.equal(row.publishedAt, post.publishedAt);
        assert.ok(row.contentUpdatedAt > post.contentUpdatedAt);
      }

      assert.deepEqual(handoffsOf(req), []);
    });

    await t.test("an autosave reads five columns of the public row, and a public write reads all of it", async () => {
      const post = await payload.create({
        collection: "posts",
        data: { title: "Counted", slug: "counted", content: "Old", _status: "published" },
      });
      const methods = ["findOne", "updateOne", "updateVersion"];

      const autosave = await recordCalls(payload, methods, () =>
        payload.update({
          collection: "posts",
          id: post.id,
          data: { content: "Draft" },
          draft: true,
          autosave: true,
        }),
      );

      assert.deepEqual(
        autosave.findOne.map(({ select }) => select),
        [{ _status: true, contentUpdatedAt: true, createdAt: true, deletedAt: true, publishedAt: true }],
      );
      assert.equal(autosave.updateOne.length, 0);

      const publish = await recordCalls(payload, methods, () =>
        payload.update({
          collection: "posts",
          id: post.id,
          data: { content: "New", _status: "published" },
        }),
      );

      assert.deepEqual(
        publish.findOne.map(({ select }) => select),
        [undefined, undefined],
      );

      // Payload writes the document first. The second update and the version are of the plugin.
      assert.deepEqual(
        publish.updateOne.map(({ returning }) => returning),
        [undefined, false],
      );
      assert.deepEqual(Object.keys(publish.updateOne[1].data), ["contentUpdatedAt"]);
      assert.deepEqual(
        publish.updateVersion.map(({ returning }) => returning),
        [false],
      );
    });

    await t.test("the search preview gets the encoded page URL", async () => {
      const user = await payload.create({
        collection: "users",
        data: { email: "preview@shop.example", password: "test-password-1" },
      });

      assert.deepEqual(
        await generateUrl(payload, { ...user, collection: "users" }, { collectionSlug: "posts", doc: { slug: "سلام" } }),
        { result: "https://shop.example/blog/%D8%B3%D9%84%D8%A7%D9%85" },
      );
    });
  } finally {
    await close();
  }

  await t.test("a freshness field that does not exist stops the start before the onInit of the app", async () => {
    const missing = (name) => `[nexload-seo] collection "posts" has no top-level field "${name}" for freshness`;
    const notStored = (name) =>
      `[nexload-seo] collection "posts" does not store the field "${name}", so freshness cannot see its change`;

    for (const [name, message] of [
      ["titel", missing("titel")],
      ["content.body", missing("content.body")],
      ["slugLine", notStored("slugLine")],
      ["pictures", notStored("pictures")],
    ]) {
      let started = false;

      await assert.rejects(
        open({
          build: createFreshnessConfig,
          freshness: ["title", name],
          onInit: () => {
            started = true;
          },
        }),
        { message },
      );
      assert.equal(started, false);
    }
  });

  await t.test("freshness accepts the meta group, a named tab, a field in a row and the file name", async () => {
    let started = 0;
    const { payload, close } = await open({
      build: createFreshnessConfig,
      freshness: ["meta", "details", "title", "subtitle"],
      onInit: () => {
        started += 1;
      },
    });

    try {
      assert.equal(started, 1);

      let post = await payload.create({
        collection: "posts",
        data: { title: "Fresh", slug: "fresh", _status: "published" },
      });

      for (const data of [
        { meta: { title: "Changed" } },
        { details: { body: "Changed" } },
        { title: "Changed" },
        { subtitle: "Changed" },
      ]) {
        await sleep(10);
        const changed = await payload.update({
          collection: "posts",
          id: post.id,
          data: { ...data, _status: "published" },
        });

        assert.ok(changed.contentUpdatedAt > post.contentUpdatedAt, `no new date for ${JSON.stringify(data)}`);
        post = changed;
      }

      const user = {
        ...(await payload.create({
          collection: "users",
          data: { email: "preview@shop.example", password: "test-password-1" },
        })),
        collection: "users",
      };

      assert.deepEqual(
        await generateUrl(payload, user, { collectionSlug: "posts", doc: { slug: "a b" } }),
        { result: "https://shop.example/blog/a%20b" },
      );
      // The path callback throws for a new post without a slug, and pictures have no path callback.
      assert.deepEqual(await generateUrl(payload, user, { collectionSlug: "posts", doc: {} }), { result: "" });
      assert.deepEqual(await generateUrl(payload, user, { collectionSlug: "pictures", doc: { alt: "A" } }), {
        result: "",
      });
    } finally {
      await close();
    }
  });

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

  await t.test("a redirect gets a permanent type if the collection requires one", async () => {
    const cases = [
      [{ redirectTypes: ["301", "302"] }, "301"],
      [{ redirectTypes: ["301", "302", "308"] }, "308"],
      [{ redirectTypes: ["302"], redirectTypeFieldOverride: { defaultValue: "302" } }, "302"],
    ];

    for (const [redirectsOptions, type] of cases) {
      const { payload, close } = await open({ redirectsOptions });

      try {
        const post = await publishPost(payload, "typed");
        await renamePost(payload, post.id, "typed-2");

        const row = await redirectFrom(payload, "/blog/typed");
        assert.equal(row.type, type);
        assert.equal(row.target, post.id);
      } finally {
        await close();
      }
    }
  });

  await t.test("the script for older redirects leaves a row with a pending draft alone", async () => {
    const { payload, close } = await open({
      redirectsOptions: { overrides: { versions: { drafts: true } } },
    });

    try {
      const to = (url) => ({ type: "custom", url });
      // `from` as it was typed, in a row that has its versions.
      const createOld = async (from, _status) => {
        const row = await payload.create({ collection: "redirects", data: { from, to: to("/live"), _status } });

        await payload.db.updateOne({ collection: "redirects", id: row.id, data: { from, updatedAt: null } });
        return row;
      };
      const read = async ({ id }) => {
        const row = await payload.findByID({ collection: "redirects", id, depth: 0 });

        return { from: row.from, url: row.to.url, status: row._status };
      };

      const published = await createOld("/draft-none/", "published");
      const neverPublished = await createOld("/draft-only/", "draft");
      // A row from before the collection had versions.
      const unversioned = await payload.db.create({
        collection: "redirects",
        data: { from: "/draft-old/", to: to("/live"), _status: "published" },
      });
      const pending = await createOld("/draft-pending/", "published");
      const pendingAgain = await createOld("/draft-again/", "draft");

      await sleep(10);
      for (const { id } of [pending, pendingAgain]) {
        await payload.update({ collection: "redirects", id, data: { to: to("/unreviewed") }, draft: true });
      }

      const refused = await normalizeRedirects(payload);

      assert.deepEqual(await read(published), { from: "/draft-none", url: "/live", status: "published" });
      assert.deepEqual(await read(neverPublished), { from: "/draft-only", url: "/live", status: "draft" });
      assert.deepEqual(await read(unversioned), { from: "/draft-old", url: "/live", status: "published" });
      assert.deepEqual(await read(pending), { from: "/draft-pending/", url: "/live", status: "published" });
      assert.deepEqual(await read(pendingAgain), { from: "/draft-again/", url: "/live", status: "draft" });
      assert.deepEqual(
        new Map(refused.map(({ id, reason }) => [id, reason])),
        new Map([pending, pendingAgain].map(({ id }) => [id, "The row has a pending draft"])),
      );

      // To publish the draft stores the key.
      await payload.update({ collection: "redirects", id: pending.id, data: { _status: "published" } });
      assert.deepEqual(await read(pending), { from: "/draft-pending", url: "/unreviewed", status: "published" });
    } finally {
      await close();
    }
  });

  await t.test("a further required field of the redirects collection refuses the rename", async () => {
    const { payload, close } = await open({
      redirectsOptions: {
        overrides: {
          fields: ({ defaultFields }) => [...defaultFields, { name: "campaign", type: "text", required: true }],
        },
      },
    });

    try {
      const post = await publishPost(payload, "strict");

      await assert.rejects(
        () => renamePost(payload, post.id, "strict-2"),
        (err) => err?.name === "ValidationError" && err.data?.errors?.[0]?.path === "campaign",
      );

      const stored = await payload.findByID({ collection: "posts", id: post.id, draft: false });
      assert.equal(stored.slug, "strict");
    } finally {
      await close();
    }
  });

  await t.test("a slug that a field hook changes is saved with its redirect without transactions", async () => {
    const { payload, close } = await open({ transactions: false });

    try {
      const article = await payload.create({
        collection: "articles",
        data: { title: "First title", _status: "published" },
      });
      assert.equal(article.slug, "first-title");

      // The guard runs before the field hooks, so it does not see this change of the path.
      const renamed = await payload.update({
        collection: "articles",
        id: article.id,
        data: { title: "Second title", _status: "published" },
      });

      assert.equal(renamed.slug, "second-title");
      const row = await redirectFrom(payload, "/articles/first-title");
      assert.equal(row.target, article.id);
      assert.equal(row.seoAutomatic, true);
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
