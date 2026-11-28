import assert from "node:assert/strict";
import { createServer } from "node:http";

import {
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
} from "payload";

export async function startIntegrationServer(getPayloadInstance) {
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

export async function runCases(t, { payload, revalidator, downRevalidator, server }) {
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

    if (server.requests.length > 0) {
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
  });

  await t.test("trash sends previous doc tags", async () => {
    const doc = await payload.create({
      collection: "products",
      data: { title: "TrashMe", slug: "trash-1", _status: "published" },
    });
    await revalidator.flush();
    server.reset();

    await payload.delete({
      collection: "products",
      id: doc.id,
      trash: true,
    });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
    assert.ok(server.requests[0].body.tags.includes("p:trash-1"));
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
}
