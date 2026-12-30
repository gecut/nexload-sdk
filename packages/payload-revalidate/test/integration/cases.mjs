import assert from "node:assert/strict";
import { createServer } from "node:http";
import process from "node:process";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { afterCommitPlugin, withTransaction } from "@nexload-sdk/payload-hooks";
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  killTransaction,
} from "payload";

import { createFixtureConfig } from "../fixtures/config.mjs";

// Payload skips the schema push for a second instance with the same tables, although it has another database.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

/**
 * Prints a plain line before Payload boots.
 *
 * The schema push prints a spinner whose first characters are not ASCII. When the test runner reads them in one piece
 * with a test result, it takes them for the next result and fails the file. A plain line between them prevents that.
 */
async function announceBoot() {
  await setImmediate();
  process.stdout.write("Booting the payload-revalidate fixture\n");
}

/**
 * Runs all cases twice, each time on its own database: without a plugin, where the batch waits for the transaction by
 * polling, and with `afterCommitPlugin()`.
 *
 * `createDb(mode)` gives the adapter for `buildConfig`, and `dropDb(mode)` removes the data before the instance is
 * destroyed. It also runs when the boot failed, so it must not need the instance.
 */
export async function runModes(t, { createDb, dialect, dropDb }) {
  for (const mode of ["polling", "commit"]) {
    const commitAware = mode === "commit";

    await t.test(
      commitAware ? "with afterCommitPlugin" : "without a plugin",
      async (st) => {
        let payload = null;
        const server = await startIntegrationServer(() => payload);

        try {
          const { logger, entries } = createTestLogger();
          const { config, revalidator, downRevalidator, seenByHooks } =
            await createFixtureConfig({
              db: createDb(mode),
              url: server.url,
              logger,
              plugins: commitAware ? [afterCommitPlugin({ logger })] : [],
            });

          await announceBoot();
          payload = await getPayload({
            key: `payload-revalidate-${dialect}-${mode}-${Date.now()}`,
            config,
          });

          try {
            await runCases(st, {
              commitAware,
              entries,
              payload,
              revalidator,
              downRevalidator,
              seenByHooks,
              server,
            });
          } finally {
            await revalidator.flush();
            await downRevalidator.flush();
          }
        } finally {
          try {
            await dropDb?.(mode);
          } finally {
            await payload?.destroy();
            await server.close();
          }
        }
      },
    );
  }
}

/** Replaces one function of an object until the test ends, and gives the original. */
function replaceMethod(t, target, name, replacement) {
  const original = target[name];

  target[name] = replacement;
  t.after(() => {
    target[name] = original;
  });

  return original;
}

const asksForPublished = ({ where }) =>
  JSON.stringify(where ?? {}).includes('"version._status":{"equals":"published"}');

/** Makes the next read of published versions fail, and gives the number of failed reads. */
function failOnce(t, db, name) {
  let failed = 0;
  const original = replaceMethod(t, db, name, function (args) {
    if (failed === 0 && asksForPublished(args)) {
      failed += 1;
      throw new Error("lookup failed");
    }

    return original.call(this, args);
  });

  return () => failed;
}

/** Runs plain SQL inside the transaction of a request. */
function runSQL(payload, req, statement) {
  const { db } = payload.db.sessions[req.transactionID];

  return db.execute ? db.execute(statement) : db.run(statement);
}

async function startIntegrationServer(getPayloadInstance) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const payload = getPayloadInstance();
    let seenDocs = [];

    if (payload) {
      const result = await payload.find({
        collection: "products",
        draft: false,
        limit: 100,
      });
      seenDocs = result.docs.map((doc) => ({
        id: doc.id,
        title: doc.title,
        slug: doc.slug,
      }));
    }

    requests.push({ body, seenDocs });
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();

  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    reset() {
      requests.length = 0;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function runCases(
  t,
  {
    commitAware,
    entries,
    payload,
    revalidator,
    downRevalidator,
    seenByHooks,
    server,
  },
) {
  /** Runs one write and gives the bodies that it sent and the warnings that it logged. */
  const observe = async (write) => {
    await revalidator.flush();
    server.reset();
    const seen = entries.length;
    const result = await write();
    await revalidator.flush();

    return {
      result,
      bodies: server.requests.map(({ body }) => body),
      warnings: entries
        .slice(seen)
        .filter(({ level }) => level === "warn")
        .map(({ event, collection, id, missing }) => ({
          event,
          collection,
          id,
          ...(missing && { missing }),
        })),
    };
  };

  await t.test("committed data visible", async () => {
    server.reset();
    const doc = await payload.create({
      collection: "products",
      data: { title: "A", slug: "a", _status: "published" },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:a"));
    const seen = server.requests[0].seenDocs.find((d) => d.id === doc.id);
    assert.equal(seen?.title, "A");
  });

  await t.test("rollback sees original data", async (st) => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "A", slug: "rollback-a", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    const req = await createLocalReq({}, payload);
    const hasTransaction = await initTransaction(req);

    if (!hasTransaction) {
      st.skip("adapter has no transactions");
      return;
    }

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { title: "B" },
      req,
    });
    await killTransaction(req);
    await revalidator.flush();

    if (commitAware) {
      assert.equal(server.requests.length, 0);
    } else if (server.requests.length > 0) {
      const seen = server.requests[0].seenDocs.find((d) => d.id === doc.id);
      assert.equal(seen?.title, "A");
    }
  });

  await t.test("nested writes in one transaction produce one batch", async (st) => {
    const p1 = await payload.create({
      collection: "products",
      data: { title: "N1", slug: "n1", _status: "published" },
    });
    const p2 = await payload.create({
      collection: "products",
      data: { title: "N2", slug: "n2", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    const req = await createLocalReq({}, payload);
    const hasTransaction = await initTransaction(req);

    if (!hasTransaction) {
      st.skip("adapter has no transactions");
      return;
    }

    await payload.update({
      collection: "products",
      id: p1.id,
      data: { title: "N1-updated" },
      req,
    });
    await payload.update({
      collection: "products",
      id: p2.id,
      data: { title: "N2-updated" },
      req,
    });
    await commitTransaction(req);
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:n1"));
    assert.ok(server.requests[0].body.tags.includes("p:n2"));
    assert.equal("expire" in server.requests[0].body, false);
  });

  await t.test("enqueue after a raw SQL write sends one request after the commit", async () => {
    const { id } = await payload.create({
      collection: "products",
      data: { title: "Before", slug: "raw", _status: "published" },
    });
    const schema = payload.db.schemaName;
    const table = schema ? `"${schema}"."products"` : `"products"`;
    /** Writes with raw SQL in a transaction that `end` closes, and gives the requests that followed. */
    const write = async (title, end) => {
      await revalidator.flush();
      server.reset();
      const req = await createLocalReq({}, payload);

      assert.equal(await initTransaction(req), true);
      await runSQL(
        payload,
        req,
        `update ${table} set title = '${title}' where id = ${id}`,
      );
      revalidator.enqueue(req, { tags: ["p:raw"] });
      assert.equal(server.requests.length, 0);
      await end(req);
      await revalidator.flush();

      return server.requests.map(({ body, seenDocs }) => ({
        body,
        title: seenDocs.find((doc) => doc.id === id)?.title,
      }));
    };

    assert.deepEqual(await write("Committed", commitTransaction), [
      { body: { tags: ["p:raw"], paths: [] }, title: "Committed" },
    ]);
    // Without the plugin a rollback also clears the ID of the request, so there the batch is sent without need.
    assert.deepEqual(
      await write("Rolled back", killTransaction),
      commitAware
        ? []
        : [{ body: { tags: ["p:raw"], paths: [] }, title: "Committed" }],
    );
  });

  // Without the plugin there is one batch per request object.
  if (commitAware) {
    await t.test("the requests of one transaction send one request", async () => {
      await revalidator.flush();
      server.reset();
      const req = await createLocalReq({}, payload);
      assert.equal(await initTransaction(req), true);

      for (const slug of ["shared-1", "shared-2"]) {
        const own = await createLocalReq({}, payload);
        own.transactionID = req.transactionID;
        await payload.create({
          collection: "products",
          data: { title: slug, slug, _status: "published" },
          req: own,
        });
      }
      await commitTransaction(req);
      await revalidator.flush();

      assert.deepEqual(
        server.requests.map(({ body }) => body),
        [{ tags: ["p:shared-1", "p:shared-2"], paths: [] }],
      );
    });
  }

  await t.test("a write in withTransaction sends its request after the commit", async (st) => {
    const { id } = await payload.create({
      collection: "products",
      data: { title: "Before", slug: "shared", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    const original = replaceMethod(st, payload.db, "commitTransaction", async function (transactionID) {
      // As long as several polls of the request take.
      await sleep(60);

      return original.call(this, transactionID);
    });
    const req = await createLocalReq({}, payload);

    await withTransaction(req, () =>
      payload.update({
        collection: "products",
        id,
        data: { title: "After" },
        req,
      }),
    );
    await revalidator.flush();

    assert.deepEqual(
      server.requests.map(({ seenDocs }) => seenDocs.find((doc) => doc.id === id)?.title),
      ["After"],
    );
  });

  await t.test("rename sends old and new tags", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "Rename", slug: "rename-a", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { slug: "rename-b" },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:rename-a"));
    assert.ok(server.requests[0].body.tags.includes("p:rename-b"));
    assert.deepEqual(server.requests[0].body.expire, ["p:rename-a"]);
  });

  await t.test("draft save and autosave over live send nothing", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "Live", slug: "live-1", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { title: "Draft 1" },
      draft: true,
    });
    await revalidator.flush();
    assert.equal(server.requests.length, 0);

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { title: "Autosave 1" },
      draft: true,
      autosave: true,
    });
    await revalidator.flush();
    assert.equal(server.requests.length, 0);
  });

  await t.test("unpublish sends previous doc tags", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "Unpub", slug: "unpub-1", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { _status: "draft" },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:unpub-1"));
    assert.deepEqual(server.requests[0].body.expire, ["p:unpub-1"]);
  });

  await t.test("trash sends previous doc tags, a purge after it nothing", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "TrashMe", slug: "trash-1", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { deletedAt: new Date().toISOString() },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(!server.requests[0].seenDocs.some(({ id }) => id === doc.id));
    assert.ok(server.requests[0].body.tags.includes("p:trash-1"));
    assert.deepEqual(server.requests[0].body.expire, ["p:trash-1"]);
    server.reset();

    await payload.delete({ collection: "products", id: doc.id, trash: true });
    await revalidator.flush();

    assert.equal(server.requests.length, 0);
  });

  await t.test("trash under a renamed draft expires the live slug", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "TrashDraft", slug: "trash-live", _status: "published" },
    });
    await payload.update({
      collection: "products",
      id: doc.id,
      data: { slug: "trash-draft" },
      draft: true,
    });
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { deletedAt: new Date().toISOString() },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.deepEqual(server.requests[0].body.expire, ["p:trash-live"]);
  });

  await t.test("bulk trash expires the slug of every document", async () => {
    const slugs = ["trash-bulk-1", "trash-bulk-2"];

    for (const slug of slugs) {
      await payload.create({
        collection: "products",
        data: { title: "TrashBulk", slug, _status: "published" },
      });
    }
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "products",
      where: { slug: { in: slugs } },
      data: { deletedAt: new Date().toISOString() },
    });
    await revalidator.flush();

    assert.deepEqual(
      server.requests.flatMap(({ body }) => body.expire).toSorted(),
      slugs.map((slug) => `p:${slug}`),
    );
  });

  await t.test("a permanent delete with trash: true sends previous doc tags", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "PurgeMe", slug: "purge-1", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    await payload.delete({ collection: "products", id: doc.id, trash: true });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:purge-1"));
    assert.deepEqual(server.requests[0].body.expire, ["p:purge-1"]);
  });

  await t.test("hard delete sends tags", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "DelMe", slug: "del-1", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    await payload.delete({
      collection: "products",
      id: doc.id,
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:del-1"));
    assert.deepEqual(server.requests[0].body.expire, ["p:del-1"]);
  });

  await t.test("skipRevalidate sends nothing", async () => {
    server.reset();
    await payload.create({
      collection: "products",
      data: { title: "Skip", slug: "skip-1", _status: "published" },
      context: { skipRevalidate: true },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 0);
  });

  await t.test("web down does not block saves", async () => {
    const start = Date.now();
    const page = await payload.create({
      collection: "pages",
      data: { slug: "down-test" },
    });
    const elapsed = Date.now() - start;

    assert.ok(page.id);
    assert.ok(elapsed < 2000, `Expected save < 2000ms, got ${elapsed}ms`);
    await downRevalidator.flush();
  });

  await t.test("global update sends global tag", async () => {
    server.reset();
    await payload.updateGlobal({
      slug: "settings",
      data: { title: "Site", _status: "published" },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("settings"));
  });

  await t.test("publish after renamed draft sends old and new slug tags", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "DraftRename", slug: "a", _status: "published" },
    });
    await revalidator.flush();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { slug: "b" },
      draft: true,
    });
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { _status: "published" },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:a"));
    assert.ok(server.requests[0].body.tags.includes("p:b"));
    assert.deepEqual(server.requests[0].body.expire, ["p:a"]);
  });

  await t.test("unpublish after draft sends last published slug tag", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "UnpubDraft", slug: "c", _status: "published" },
    });
    await revalidator.flush();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { title: "Draft edit" },
      draft: true,
    });
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { _status: "draft" },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:c"));
    assert.deepEqual(server.requests[0].body.expire, ["p:c"]);
  });

  await t.test("localized published-version recovery sends flattened old tag", async () => {
    const doc = await payload.create({
      collection: "articles",
      data: { slug: "la", _status: "published" },
    });
    await revalidator.flush();

    await payload.update({
      collection: "articles",
      id: doc.id,
      data: { slug: "lb" },
      draft: true,
    });
    await revalidator.flush();
    server.reset();

    await payload.update({
      collection: "articles",
      id: doc.id,
      data: { _status: "published" },
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    const tags = server.requests[0].body.tags;
    assert.ok(tags.includes("a:la"), `tags: ${tags}`);
    assert.ok(tags.includes("a:lb"), `tags: ${tags}`);
    assert.ok(!tags.some((tag) => tag.includes("[object Object]")));
  });

  await t.test("a failed version lookup fails the save", async (st) => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "Before", slug: "lookup-1", _status: "published" },
    });
    await payload.update({
      collection: "products",
      id: doc.id,
      data: { title: "After" },
      draft: true,
    });
    await revalidator.flush();
    server.reset();

    const failed = failOnce(st, payload.db, "findVersions");
    const publish = () =>
      payload.update({
        collection: "products",
        id: doc.id,
        data: { title: "After", _status: "published" },
      });
    const storedTitle = async () =>
      (await payload.findByID({ collection: "products", id: doc.id })).title;

    await assert.rejects(publish(), /lookup failed/);
    await revalidator.flush();
    assert.equal(failed(), 1);
    assert.equal(await storedTitle(), "Before");
    assert.equal(server.requests.length, 0);

    await publish();
    await revalidator.flush();
    assert.equal(await storedTitle(), "After");
    assert.equal(server.requests.length, 1);
  });

  await t.test("a failed version lookup fails the save of a global", async (st) => {
    await payload.updateGlobal({
      slug: "settings",
      data: { title: "Before", _status: "published" },
    });
    await payload.updateGlobal({
      slug: "settings",
      data: { title: "After" },
      draft: true,
    });
    await revalidator.flush();
    server.reset();

    const failed = failOnce(st, payload.db, "findGlobalVersions");
    const publish = () =>
      payload.updateGlobal({
        slug: "settings",
        data: { title: "After", _status: "published" },
      });

    await assert.rejects(publish(), /lookup failed/);
    await revalidator.flush();
    assert.equal(failed(), 1);
    assert.equal(
      (await payload.findGlobal({ slug: "settings" })).title,
      "Before",
    );
    assert.equal(server.requests.length, 0);

    await publish();
    await revalidator.flush();
    assert.equal(server.requests.length, 1);
  });

  await t.test("restoring a version sends the tags of the version that was live", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "Restore", slug: "va", _status: "published" },
    });

    for (const slug of ["vb", "vc"]) {
      await payload.update({
        collection: "products",
        id: doc.id,
        data: { slug, _status: "published" },
      });
    }
    await payload.update({
      collection: "products",
      id: doc.id,
      data: { title: "Draft" },
      draft: true,
    });
    const { docs: versions } = await payload.findVersions({
      collection: "products",
      where: {
        and: [
          { parent: { equals: doc.id } },
          { "version.slug": { equals: "va" } },
        ],
      },
    });
    await revalidator.flush();
    server.reset();

    assert.equal(versions.length, 1);
    await payload.restoreVersion({
      collection: "products",
      id: versions[0].id,
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.deepEqual(server.requests[0].body.tags, ["p:va", "p:vc"]);
    assert.deepEqual(server.requests[0].body.expire, ["p:vc"]);
  });

  await t.test("one autosave costs one read of the main row and no version read of ours", async (st) => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "Autosave", slug: "autosave-1", _status: "published" },
    });
    await payload.update({
      collection: "products",
      id: doc.id,
      data: { title: "Draft" },
      draft: true,
      autosave: true,
    });
    await revalidator.flush();

    const mainReads = [];
    let versionReads = 0;
    const findOne = replaceMethod(st, payload.db, "findOne", async function (args) {
      const row = await findOne.call(this, args);

      if (args.select?._status === true) {
        // The adapter lists every field and leaves the ones it did not read undefined.
        mainReads.push(
          Object.keys(row).filter((key) => row[key] !== undefined).toSorted(),
        );
      }

      return row;
    });
    const findVersions = replaceMethod(st, payload.db, "findVersions", function (args) {
      versionReads += asksForPublished(args) ? 1 : 0;

      return findVersions.call(this, args);
    });

    await payload.update({
      collection: "products",
      id: doc.id,
      data: { title: "Draft again" },
      draft: true,
      autosave: true,
    });

    assert.deepEqual(mainReads, [["_status", "id", "updatedAt"]]);
    assert.equal(versionReads, 0);
  });

  await t.test("a publish over a draft keeps query.depth, fallbackLocale and context for the next hook", async () => {
    const doc = await payload.create({
      collection: "articles",
      data: { slug: "keep-a", _status: "published" },
      locale: "en",
    });
    await payload.update({
      collection: "articles",
      id: doc.id,
      data: { slug: "keep-b" },
      draft: true,
      locale: "en",
    });
    await payload.update({
      collection: "articles",
      id: doc.id,
      data: { _status: "published" },
      context: { from: "editor" },
      depth: 2,
      fallbackLocale: false,
      locale: "en",
    });
    await revalidator.flush();

    const { before, after } = seenByHooks;
    assert.equal(before.depth, 2);
    assert.deepEqual(after, before);
    assert.equal(after.context, before.context);
    assert.equal(after.context.from, "editor");
  });

  await t.test("draft saves and an autosave after an unpublish send nothing", async () => {
    const { id } = await payload.create({
      collection: "products",
      data: { title: "Unpub", slug: "unpub-quiet", _status: "published" },
    });
    const update = (data, options) =>
      observe(() =>
        payload.update({ collection: "products", id, data, ...options }),
      );

    await update({ title: "Draft" }, { draft: true });
    const unpublish = await update({ _status: "draft" });
    assert.deepEqual(
      unpublish.bodies.map(({ tags, expire }) => ({ tags, expire })),
      [{ tags: ["p:unpub-quiet"], expire: ["p:unpub-quiet"] }],
    );

    for (const options of [
      { draft: true },
      { draft: true },
      { draft: true, autosave: true },
    ]) {
      const { bodies } = await update({ title: "Later" }, options);
      assert.deepEqual(bodies, []);
    }
  });

  await t.test("a renamed draft of a flag-based collection sends the old slug", async () => {
    const { id } = await payload.create({
      collection: "flags",
      data: { slug: "old", isActive: true, _status: "published" },
    });
    await payload.update({
      collection: "flags",
      id,
      data: { slug: "new" },
      draft: true,
    });
    const { bodies } = await observe(() =>
      payload.update({
        collection: "flags",
        id,
        data: { _status: "published" },
      }),
    );

    assert.equal(bodies.length, 1);
    assert.deepEqual(bodies[0].tags, ["f:new", "f:old"]);
    assert.deepEqual(bodies[0].expire, ["f:old"]);
  });

  await t.test("a renamed localized slug expires tags that hold only the ID", async () => {
    const { id } = await payload.create({
      collection: "guides",
      data: { title: "Guide", slug: "g-old", _status: "published" },
    });
    const update = async (data, options) => {
      const { bodies } = await observe(() =>
        payload.update({ collection: "guides", id, data, ...options }),
      );

      return bodies.map(({ expire }) => expire);
    };
    const own = [`g:fa:${id}`, `g:en:${id}`];
    const published = { _status: "published" };

    await update({ slug: "g-en", ...published }, { locale: "en" });
    assert.deepEqual(await update({ title: "Text", ...published }), [undefined]);
    assert.deepEqual(await update({ slug: "g-new", ...published }), [own]);

    assert.deepEqual(await update({ slug: "g-draft" }, { draft: true }), []);
    assert.deepEqual(await update(published), [own]);

    assert.deepEqual(
      await update({ title: "All", ...published }, { locale: "all" }),
      [undefined],
    );
    assert.deepEqual(
      await update(
        { slug: { fa: "g-draft", en: "g-en-2" }, ...published },
        { locale: "all" },
      ),
      [own],
    );
  });

  await t.test("a slug renamed in another locale than the one of the request expires tags that hold only the ID", async () => {
    const { id } = await payload.create({
      collection: "guides",
      data: { title: "Guide", slug: "fa-old", _status: "published" },
      locale: "fa",
    });
    const published = { _status: "published" };
    const expired = async (write) =>
      (await observe(write)).bodies.map(({ expire }) => expire);
    const update = (data, options) =>
      expired(() => payload.update({ collection: "guides", id, data, ...options }));
    const restore = async (locale, slug) => {
      const { docs } = await payload.findVersions({
        collection: "guides",
        where: {
          and: [
            { parent: { equals: id } },
            { "version._status": { equals: "published" } },
            { "version.slug": { equals: slug } },
          ],
        },
        locale: "en",
        sort: "-updatedAt",
        limit: 1,
      });

      return expired(() =>
        payload.restoreVersion({ collection: "guides", id: docs[0].id, locale }),
      );
    };
    const liveSlugs = async () =>
      (await payload.findByID({ collection: "guides", id, locale: "all" })).slug;
    const own = [`g:fa:${id}`, `g:en:${id}`];

    await update({ slug: "en-old", ...published }, { locale: "en" });

    // A draft that renames nothing, published in the other locale.
    assert.deepEqual(await update({ title: "Text" }, { draft: true, locale: "en" }), []);
    assert.deepEqual(await update(published, { locale: "fa" }), [undefined]);

    // A draft that is renamed in one locale and published in the other.
    assert.deepEqual(await update({ slug: "en-new" }, { draft: true, locale: "en" }), []);
    assert.deepEqual(await update(published, { locale: "fa" }), [own]);
    assert.deepEqual(await liveSlugs(), { fa: "fa-old", en: "en-new" });

    // The restore of an older version, over a published document and over a draft of it.
    assert.deepEqual(await restore("fa", "en-old"), [own]);
    assert.deepEqual(await liveSlugs(), { fa: "fa-old", en: "en-old" });
    assert.deepEqual(await restore("fa", "en-old"), [undefined]);
    assert.deepEqual(await update({ title: "Draft" }, { draft: true, locale: "fa" }), []);
    assert.deepEqual(await restore("fa", "en-new"), [own]);
    assert.deepEqual(await liveSlugs(), { fa: "fa-old", en: "en-new" });

    // The slug of the draft stays a draft when only the other locale is published.
    assert.deepEqual(await update({ slug: "en-draft" }, { draft: true, locale: "en" }), []);
    assert.deepEqual(
      await update(published, { locale: "fa", publishSpecificLocale: "fa" }),
      [undefined],
    );
    assert.deepEqual(await liveSlugs(), { fa: "fa-old", en: "en-new" });
  });

  await t.test("restoring a localized version sends the slug that was live", async () => {
    for (const [locale, old, live] of [
      ["fa", "a:lold", "a:lnew"],
      ["en", "a:lold-en", "a:lnew-en"],
    ]) {
      const { id } = await payload.create({
        collection: "articles",
        data: { slug: "lold", _status: "published" },
      });
      const update = (slug, language) =>
        payload.update({
          collection: "articles",
          id,
          data: { slug, _status: "published" },
          locale: language,
        });

      await update("lold-en", "en");
      const { docs: versions } = await payload.findVersions({
        collection: "articles",
        where: { parent: { equals: id } },
        sort: "-updatedAt",
        limit: 1,
      });
      await update("lnew", "fa");
      await update("lnew-en", "en");

      const { bodies } = await observe(() =>
        payload.restoreVersion({
          collection: "articles",
          id: versions[0].id,
          locale,
        }),
      );

      assert.equal(bodies.length, 1);
      assert.deepEqual(bodies[0].tags, [old, live]);
      assert.deepEqual(bodies[0].expire, [live]);
    }
  });

  await t.test("restoring a version without a slug in the locale of the request gives no warning", async () => {
    const { id } = await payload.create({
      collection: "articles",
      data: { slug: "only-fa", _status: "published" },
    });
    const { docs: versions } = await payload.findVersions({
      collection: "articles",
      where: { parent: { equals: id } },
      limit: 1,
    });
    await payload.update({
      collection: "articles",
      id,
      data: { slug: "later-en", _status: "published" },
      locale: "en",
    });

    const { bodies, warnings } = await observe(() =>
      payload.restoreVersion({
        collection: "articles",
        id: versions[0].id,
        locale: "en",
        fallbackLocale: false,
      }),
    );

    assert.deepEqual(warnings, []);
    assert.deepEqual(bodies[0].expire, ["a:later-en"]);
  });

  await t.test("unpublishAllLocales expires the live tags, with and without a pending draft", async () => {
    for (const hasDraft of [false, true]) {
      const slug = `all-${hasDraft}`;
      const { id } = await payload.create({
        collection: "products",
        data: { title: "All", slug, _status: "published" },
      });

      if (hasDraft) {
        await payload.update({
          collection: "products",
          id,
          data: { title: "Draft" },
          draft: true,
        });
      }

      const { bodies } = await observe(() =>
        payload.update({
          collection: "products",
          id,
          data: { _status: "draft" },
          unpublishAllLocales: true,
        }),
      );

      const { _status } = await payload.findByID({ collection: "products", id });
      assert.equal(_status, "draft");
      assert.deepEqual(
        bodies.map(({ expire }) => expire),
        [[`p:${slug}`]],
      );
    }
  });

  await t.test("a pruned published version gives one warning", async () => {
    const { id } = await payload.create({
      collection: "few",
      data: { slug: "old", _status: "published" },
    });
    for (let save = 0; save < 3; save += 1) {
      const { warnings } = await observe(() =>
        payload.update({
          collection: "few",
          id,
          data: { slug: "new" },
          draft: true,
        }),
      );
      assert.deepEqual(warnings, []);
    }
    const publish = (documentId) =>
      observe(() =>
        payload.update({
          collection: "few",
          id: documentId,
          data: { _status: "published" },
        }),
      );
    const pruned = await publish(id);

    assert.deepEqual(pruned.bodies[0].tags, ["few:new"]);
    assert.deepEqual(pruned.warnings, [
      { event: "revalidate.version.pruned", collection: "few", id },
    ]);

    const fresh = await payload.create({
      collection: "few",
      data: { slug: "first", _status: "draft" },
      draft: true,
    });
    const first = await publish(fresh.id);

    assert.deepEqual(first.bodies[0].tags, ["few:first"]);
    assert.deepEqual(first.warnings, []);
  });

  await t.test("a write with select gives a warning when _status is missing", async () => {
    const updateTitle = async (collection, data) => {
      const { id } = await payload.create({
        collection,
        data: { title: "A", _status: "published", ...data },
      });

      return observe(() =>
        payload.update({
          collection,
          id,
          data: { title: "B" },
          select: { title: true },
        }),
      );
    };
    const stripped = await updateTitle("products", { slug: "stripped" });

    assert.deepEqual(stripped.warnings, [
      {
        event: "revalidate.document.stripped",
        collection: "products",
        id: stripped.result.id,
        missing: ["_status", "slug"],
      },
    ]);

    const forced = await updateTitle("flags", {
      slug: "forced",
      isActive: true,
    });

    assert.deepEqual(forced.warnings, []);
    assert.deepEqual(forced.bodies[0].tags, ["f:forced"]);
    assert.equal("expire" in forced.bodies[0], false);
  });

  await t.test("a write with select gives the same warning when only slug is missing", async () => {
    const { id } = await payload.create({
      collection: "items",
      data: { slug: "item-old" },
    });
    const { bodies, warnings } = await observe(() =>
      payload.update({
        collection: "items",
        id,
        data: { slug: "item-new" },
        select: { cat: true },
      }),
    );

    assert.deepEqual(warnings, [
      {
        event: "revalidate.document.stripped",
        collection: "items",
        id,
        missing: ["slug"],
      },
    ]);
    assert.deepEqual(bodies[0].expire, ["item:item-old"]);
  });

  await t.test("a rule that handles both shapes of a relation sends both categories", async () => {
    const cats = [];
    for (const title of ["One", "Two"]) {
      cats.push(await payload.create({ collection: "cats", data: { title } }));
    }
    const { id } = await payload.create({
      collection: "items",
      data: { slug: "moved", cat: cats[0].id },
    });
    const { bodies, result } = await observe(() =>
      payload.update({ collection: "items", id, data: { cat: cats[1].id } }),
    );

    assert.equal(result.cat.title, "Two");
    assert.deepEqual(bodies[0].tags.toSorted(), [
      `cat:${cats[0].id}`,
      `cat:${cats[1].id}`,
      "item:moved",
    ]);
  });

  await t.test("a global sends nothing for a draft save and expires on an unpublish", async () => {
    const update = (data, options) =>
      observe(() => payload.updateGlobal({ slug: "settings", data, ...options }));

    await update({ title: "Live", _status: "published" });
    assert.deepEqual((await update({ title: "D1" }, { draft: true })).bodies, []);

    const unpublish = await update({ _status: "draft" });
    assert.deepEqual(
      unpublish.bodies.map(({ tags, expire }) => ({ tags, expire })),
      [{ tags: ["settings"], expire: ["settings"] }],
    );
    assert.deepEqual((await update({ title: "D2" }, { draft: true })).bodies, []);
  });

  await t.test("unpublishAllLocales expires the live tags of a global with a pending draft", async () => {
    const update = (data, options) =>
      observe(() => payload.updateGlobal({ slug: "settings", data, ...options }));

    await update({ title: "Live", _status: "published" });
    await update({ title: "Draft" }, { draft: true });
    const { bodies } = await update(
      { _status: "draft" },
      { unpublishAllLocales: true },
    );

    assert.equal((await payload.findGlobal({ slug: "settings" }))._status, "draft");
    assert.deepEqual(
      bodies.map(({ expire }) => expire),
      [["settings"]],
    );
  });

  await t.test("restoring a version of a global sends what is live and what was live", async () => {
    const update = (data, options) =>
      payload.updateGlobal({ slug: "settings", data, ...options });
    const restoreLatest = async (status) => {
      const { docs: versions } = await payload.findGlobalVersions({
        slug: "settings",
        where: { "version._status": { equals: status } },
        sort: "-updatedAt",
        limit: 1,
      });

      return () =>
        observe(() =>
          payload.restoreGlobalVersion({ slug: "settings", id: versions[0].id }),
        );
    };

    await update({ home: "old", _status: "published" });
    const restorePublished = await restoreLatest("published");
    await update({ home: "new", _status: "published" });
    const published = await restorePublished();

    assert.equal((await payload.findGlobal({ slug: "settings" })).home, "old");
    assert.equal(published.bodies.length, 1);
    assert.deepEqual(published.bodies[0].tags, ["settings", "home:old", "home:new"]);
    assert.equal("expire" in published.bodies[0], false);
    assert.deepEqual(published.warnings, []);

    await update({ home: "draft" }, { draft: true });
    const draft = await (await restoreLatest("draft"))();

    assert.equal(draft.bodies.length, 1);
    assert.deepEqual(draft.bodies[0].tags, ["settings", "home:old"]);
    assert.deepEqual(draft.bodies[0].expire, ["settings"]);
  });
}
