import assert from "node:assert/strict";
import { test } from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { tagNames } from "../dist/own-tags.js";
import { createTestRevalidator } from "../dist/testing.js";
import { makeReq } from "./fake-request.mjs";

const productRules = {
  tags: ({ doc, previousDoc }) => [
    "catalog",
    `id:${doc.id}`,
    ...[...new Set([doc.slug, previousDoc?.slug])]
      .filter(Boolean)
      .map((slug) => `product:${slug}`),
  ],
};

/** Runs the hooks of one collection and gives what they send. */
function setup(rules = productRules, slug = "products") {
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });
  const { afterChange, afterDelete } = revalidator.hooks(slug, rules);
  const collection = { slug };

  return {
    calls,
    entries,
    revalidator,
    change: async (doc, previousDoc, req = makeReq()) => {
      await afterChange[0]({
        doc,
        previousDoc: previousDoc ?? {},
        operation: previousDoc ? "update" : "create",
        req,
        collection,
      });
    },
    remove: async (doc, req = makeReq()) => {
      await afterDelete[0]({ doc, req, collection });
    },
  };
}

test("a tag names a value that stands between separators or at an end", () => {
  for (const [tag, value] of [
    ["product:12", 12],
    ["12", 12],
    ["12:reviews", 12],
    ["price/12.fa", 12],
    ["product:112:12", 12],
    ["product_12-fa", "12"],
    ["product:red-chair", "red-chair"],
    ["product:fa:میز", "میز"],
    ["zero:0", 0],
  ]) {
    assert.equal(tagNames(tag, value), true, `${tag} names ${value}`);
  }

  for (const [tag, value] of [
    ["product:121", 12],
    ["product:212", 12],
    ["product:v12", 12],
    ["product:میزها", "میز"],
    ["catalog", "cat"],
    ["catalog", ""],
    ["product:", ""],
    ["", 12],
  ]) {
    assert.equal(tagNames(tag, value), false, `${tag} does not name ${value}`);
  }
});

test("a delete expires the tags that name the document", async () => {
  const { calls, remove, revalidator } = setup();

  await remove({ id: 1, slug: "a" });
  await revalidator.flush();

  assert.deepEqual(calls, [
    {
      tags: ["catalog", "id:1", "product:a"],
      paths: [],
      expire: ["id:1", "product:a"],
    },
  ]);
});

for (const [name, doc, previousDoc, rules] of [
  [
    "an unpublish",
    { id: 1, slug: "a", _status: "draft" },
    { id: 1, slug: "a", _status: "published" },
  ],
  [
    "a trash",
    { id: 1, slug: "a", deletedAt: "2026-01-01T00:00:00.000Z" },
    { id: 1, slug: "a", deletedAt: null },
  ],
  [
    "a flag that hides the document",
    { id: 1, slug: "a", isActive: false },
    { id: 1, slug: "a", isActive: true },
    { isPublic: (record) => record.isActive === true },
  ],
]) {
  test(`${name} expires the tags that name the document`, async () => {
    const { calls, change, revalidator } = setup({ ...productRules, ...rules });

    await change(doc, previousDoc);
    await revalidator.flush();

    assert.deepEqual(calls, [
      {
        tags: ["catalog", "id:1", "product:a"],
        paths: [],
        expire: ["id:1", "product:a"],
      },
    ]);
  });
}

test("a write that renames and hides a document expires the slug that was public", async () => {
  const { calls, change, revalidator } = setup();

  await change(
    { id: 1, slug: "new", _status: "draft" },
    { id: 1, slug: "old", _status: "published" },
  );
  await revalidator.flush();

  assert.deepEqual(calls[0].expire, ["id:1", "product:old"]);
});

test("a rename expires the tags that name the old slug or the document", async () => {
  const { calls, change, revalidator } = setup();

  await change({ id: 1, slug: "new" }, { id: 1, slug: "old" });
  await revalidator.flush();

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].expire, ["id:1", "product:old"]);
  assert.deepEqual(calls[0].tags, [
    "catalog",
    "id:1",
    "product:new",
    "product:old",
  ]);
});

for (const [name, slug, previousSlug, expired] of [
  ["a renamed slug", "new", "old", true],
  ["a slug that was removed", null, "old", true],
  ["a slug renamed in one locale", { fa: "n", en: "e" }, { fa: "o", en: "e" }, true],
  ["the same slug", "a", "a", false],
  ["the same slug in all locales", { fa: "a", en: "e" }, { fa: "a", en: "e" }, false],
  ["a first slug", "a", null, false],
  ["a first slug after an empty one", "a", "", false],
]) {
  test(`${name}: tags with only the ID ${expired ? "expire" : "stay on max"}`, async () => {
    const { calls, change, revalidator } = setup({
      tags: ({ doc }) => ["products", `product:fa:${doc.id}`, `product:en:${doc.id}`],
    });

    await change({ id: 12, slug }, { id: 12, slug: previousSlug });
    await revalidator.flush();

    const own = ["product:fa:12", "product:en:12"];

    assert.deepEqual(calls, [
      {
        tags: ["products", ...own],
        paths: [],
        ...(expired && { expire: own }),
      },
    ]);
  });
}

test("a result without the slug, as select gives it, counts as a rename", async () => {
  const { calls, change, revalidator } = setup();

  await change({ id: 1, title: "t" }, { id: 1, slug: "a", title: "t" });
  await revalidator.flush();

  assert.deepEqual(calls[0].expire, ["id:1", "product:a"]);
});

test("a create and an ordinary update have no expire key", async () => {
  const { calls, change, revalidator } = setup();

  await change({ id: 1, slug: "a" });
  await change({ id: 1, slug: "a", title: "new" }, { id: 1, slug: "a" });
  await revalidator.flush();

  const batch = { tags: ["catalog", "id:1", "product:a"], paths: [] };

  assert.deepEqual(calls, [batch, batch]);
});

test("a delete of a document that was not public sends nothing", async () => {
  const { calls, remove, revalidator } = setup({
    ...productRules,
    expire: ["price"],
  });

  await remove({ id: 1, slug: "a", _status: "draft" });
  await revalidator.flush();

  assert.deepEqual(calls, []);
});

test("a deleted document without a slug expires its ID tag", async () => {
  const { calls, remove, revalidator } = setup(
    { tags: ({ doc }) => ["reviews", `review:${doc.id}`] },
    "reviews",
  );

  await remove({ id: 7 });
  await remove({ id: 8, slug: null });
  await remove({ id: 9, slug: "" });
  await revalidator.flush();

  assert.deepEqual(
    calls.map(({ expire }) => expire),
    [["review:7"], ["review:8"], ["review:9"]],
  );
});

test("an unpublished global expires the tag with its slug", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const { afterChange } = revalidator.globalHooks("site-settings", {
    tags: () => ["content", "global:site-settings"],
  });
  const change = (doc, previousDoc) =>
    afterChange[0]({
      doc,
      previousDoc,
      req: makeReq(),
      global: { slug: "site-settings" },
    });

  await change({ _status: "published" }, { _status: "published" });
  await change({ _status: "draft" }, { _status: "published" });
  await revalidator.flush();

  const tags = ["content", "global:site-settings"];

  assert.deepEqual(calls, [
    { tags, paths: [] },
    { tags, paths: [], expire: ["global:site-settings"] },
  ]);
});

test("rules.expire adds to the default and need not repeat a tag", async () => {
  const { calls, change, remove, revalidator } = setup({
    ...productRules,
    expire: ({ doc }) => [`price:${doc.id}`],
  });

  await change({ id: 1, slug: "a" }, { id: 1, slug: "a" });
  await remove({ id: 1, slug: "a" });
  await revalidator.flush();

  const tags = ["catalog", "id:1", "product:a", "price:1"];

  assert.deepEqual(calls, [
    { tags, paths: [], expire: ["price:1"] },
    { tags, paths: [], expire: ["id:1", "product:a", "price:1"] },
  ]);
});

test("rules.expire can be a list, and works without rules.tags", async () => {
  const { calls, change, revalidator } = setup({ expire: ["prices"] });

  await change({ id: 1, slug: "a" });
  await revalidator.flush();

  assert.deepEqual(calls, [
    { tags: ["prices"], paths: [], expire: ["prices"] },
  ]);
});

test("ctx.removed is true when no version is public any more", async () => {
  const seen = [];
  const { change, remove, revalidator } = setup({
    tags: ({ removed }) => {
      seen.push(removed);

      return ["catalog"];
    },
  });

  await remove({ id: 1, slug: "a" });
  assert.deepEqual(seen.splice(0), [true]);

  await change({ id: 1, _status: "draft" }, { id: 1, _status: "published" });
  assert.deepEqual(seen.splice(0), [true]);

  await change({ id: 1, slug: "new" }, { id: 1, slug: "old" });
  assert.deepEqual(seen.splice(0), [false, false]);

  await change({ id: 1, slug: "a" });
  assert.deepEqual(seen.splice(0), [false]);
  await revalidator.flush();
});

test("send({ expire }) puts the tag into both lists", async () => {
  const { revalidator, calls } = createTestRevalidator();

  await revalidator.send({ expire: ["product:a", "product:a"] });
  await revalidator.send({ tags: ["product:a", "b"], expire: ["product:a"] });
  await revalidator.send({ tags: ["b"], expire: [] });

  assert.deepEqual(calls, [
    { tags: ["product:a"], paths: [], expire: ["product:a"] },
    { tags: ["product:a", "b"], paths: [], expire: ["product:a"] },
    { tags: ["b"], paths: [] },
  ]);
});

for (const order of ["change first", "delete first"]) {
  test(`expire wins when two hooks of one transaction name one tag, ${order}`, async () => {
    const { calls, change, remove, revalidator } = setup();
    const req = makeReq({ transactionID: "tx-1" });
    const steps = [
      () => change({ id: 1, slug: "a" }, { id: 1, slug: "a" }, req),
      () => remove({ id: 1, slug: "a" }, req),
    ];

    for (const step of order === "change first" ? steps : steps.toReversed()) {
      await step();
    }

    delete req.transactionID;
    await revalidator.flush();

    assert.deepEqual(calls, [
      {
        tags: ["catalog", "id:1", "product:a"],
        paths: [],
        expire: ["id:1", "product:a"],
      },
    ]);
  });
}

test("an invalid expire tag is dropped with one warning in a hook and rejects send()", async () => {
  const { calls, entries, remove, revalidator } = setup({
    ...productRules,
    expire: ["bad tag"],
  });

  // The tag of this slug is not valid either, and it names the document. It is reported once.
  await remove({ id: 1, slug: "a b" });
  await revalidator.flush();

  assert.deepEqual(calls, [
    { tags: ["catalog", "id:1"], paths: [], expire: ["id:1"] },
  ]);
  assert.deepEqual(
    entries
      .filter(({ event }) => event === "revalidate.target.dropped")
      .map(({ invalid, level }) => ({ invalid, level })),
    [{ invalid: ["product:a b", "bad tag"], level: "warn" }],
  );

  await assert.rejects(revalidator.send({ expire: ["bad tag"] }), {
    name: "TypeError",
    message: "payload-revalidate: invalid targets: bad tag",
  });
  assert.equal(calls.length, 1);
});

test("a tag that is not a string is dropped, and the others are still sent", async () => {
  const { calls, entries, remove, revalidator } = setup({
    tags: ({ doc }) => [undefined, `id:${doc.id}`],
  });

  await remove({ id: 1 });
  await revalidator.flush();

  assert.deepEqual(calls, [{ tags: ["id:1"], paths: [], expire: ["id:1"] }]);
  assert.ok(!entries.some(({ event }) => event === "revalidate.hook.failed"));
});

test("a dynamic pattern without a type is dropped with a warning in a hook and rejects send()", async () => {
  const { calls, change, entries, revalidator } = setup({
    paths: [
      "/shop/[slug]",
      { path: "/shop/[slug]", type: "page" },
      "/shop/a",
    ],
  });

  await change({ id: 1, slug: "a" });
  await revalidator.flush();

  assert.deepEqual(calls, [
    {
      tags: [],
      paths: [{ path: "/shop/[slug]", type: "page" }, { path: "/shop/a" }],
    },
  ]);
  assert.deepEqual(
    entries
      .filter(({ event }) => event === "revalidate.target.dropped")
      .map(({ invalid }) => invalid),
    [["/shop/[slug]"]],
  );
  await assert.rejects(revalidator.send({ paths: ["/shop/[slug]"] }), TypeError);
});
