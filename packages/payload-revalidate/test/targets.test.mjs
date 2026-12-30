import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_BODY_BYTES,
  MAX_TARGETS,
  chunkBatch,
  isSafePath,
  isSafeTag,
  normalizePath,
  normalizeTargets,
} from "../dist/wire.js";

test("isSafeTag accepts valid ASCII and Persian tags and rejects invalid ones", () => {
  assert.equal(isSafeTag("products"), true);
  assert.equal(isSafeTag("product:fa:میز"), true);
  assert.equal(isSafeTag("product:fa:۱۲۳"), true);
  assert.equal(isSafeTag("a/b.c-d_e"), true);

  assert.equal(isSafeTag(""), false);
  assert.equal(isSafeTag("a b"), false);
  assert.equal(isSafeTag("a\nb"), false);
  assert.equal(isSafeTag("\u0000"), false);
  assert.equal(isSafeTag("a\u200Cb"), false);
  assert.equal(isSafeTag("a".repeat(257)), false);
});

test("isSafePath checks encoded path pattern and length", () => {
  assert.equal(isSafePath("/"), true);
  assert.equal(isSafePath("/shop/%D9%85%DB%8C%D8%B2"), true);
  assert.equal(isSafePath("/product/[slug]"), true);
  assert.equal(isSafePath("/blog/[...slug]"), true);
  assert.equal(isSafePath("/docs/[[...slug]]"), true);
  assert.equal(isSafePath("shop"), false);
  assert.equal(isSafePath("/a b"), false);
  assert.equal(isSafePath("/a%zz"), false);
  assert.equal(isSafePath("/a%"), false);
  assert.equal(isSafePath("/a%4"), false);
  assert.equal(isSafePath("/a%4f"), true);
  assert.equal(isSafePath("/" + "a".repeat(1024)), false);
});

test("normalizePath encodes, preserves already-encoded paths, and drops invalid ones", () => {
  assert.deepEqual(normalizePath("/p/a%2Fb"), {
    path: "/p/a%2Fb",
  });
  assert.deepEqual(normalizePath("/shop/میز"), {
    path: "/shop/%D9%85%DB%8C%D8%B2",
  });
  assert.deepEqual(normalizePath("/shop/%D9%85%DB%8C%D8%B2"), {
    path: "/shop/%D9%85%DB%8C%D8%B2",
  });
  assert.deepEqual(normalizePath({ path: "/blog", type: "layout" }), {
    path: "/blog",
    type: "layout",
  });
  assert.deepEqual(normalizePath({ path: "/product/[slug]", type: "page" }), {
    path: "/product/[slug]",
    type: "page",
  });
  assert.deepEqual(normalizePath({ path: "/blog/[...slug]", type: "page" }), {
    path: "/blog/[...slug]",
    type: "page",
  });
  assert.deepEqual(
    normalizePath({ path: "/docs/[[...slug]]", type: "layout" }),
    { path: "/docs/[[...slug]]", type: "layout" },
  );
  assert.equal(normalizePath("shop"), null);
  assert.equal(normalizePath("/%E0%A4%A"), null);
  assert.deepEqual(normalizePath("/a b"), { path: "/a%20b" });
  assert.deepEqual(normalizePath(`/${"a".repeat(1023)}`), {
    path: `/${"a".repeat(1023)}`,
  });
  assert.equal(normalizePath(`/${"a".repeat(1024)}`), null);
});

test("normalizePath rejects a dynamic pattern without a type, which Next.js ignores", () => {
  for (const path of [
    "/shop/[slug]",
    "/shop/[slug]/",
    "/[lang]/shop",
    "/blog/[...slug]",
    "/docs/[[...slug]]",
  ]) {
    assert.equal(normalizePath(path), null, path);
    assert.equal(normalizePath({ path }), null, path);
    assert.deepEqual(normalizePath({ path, type: "page" }), {
      path,
      type: "page",
    });
  }

  // Only a whole segment in brackets is dynamic.
  for (const path of ["/a[1]", "/[1]a", "/a[1]/b", "/[]"]) {
    assert.deepEqual(normalizePath(path), { path });
  }
});

test("normalizePath encodes a query and a hash as part of the path", () => {
  assert.deepEqual(normalizePath("/search?q=1"), { path: "/search%3Fq=1" });
  assert.deepEqual(normalizePath("/a#b"), { path: "/a%23b" });
});

test("normalizePath rejects a surrogate without its pair", () => {
  assert.equal(normalizePath("/a\uD800"), null);
  assert.equal(normalizePath("/a\uDC00b"), null);
  assert.deepEqual(normalizePath("/😀"), { path: "/%F0%9F%98%80" });
});

test("normalizeTargets keeps expire a subset of tags", () => {
  assert.deepEqual(
    normalizeTargets({
      tags: ["a", "b"],
      expire: ["c", "b", "c", "bad tag"],
    }),
    {
      batch: { tags: ["a", "b", "c"], paths: [], expire: ["c", "b"] },
      invalid: ["bad tag"],
    },
  );
  assert.deepEqual(normalizeTargets({ tags: ["a"], expire: [] }).batch, {
    tags: ["a"],
    paths: [],
  });
});

test("normalizeTargets deduplicates preserving first-seen order and collects invalid inputs", () => {
  const result = normalizeTargets({
    tags: ["a", "a", "bad tag", "b"],
    paths: [
      "/x",
      { path: "/x" },
      { path: "/x", type: "page" },
      "no-leading-slash",
      "/shop/میز",
      "/shop/%D9%85%DB%8C%D8%B2",
    ],
  });

  assert.deepEqual(result.batch, {
    tags: ["a", "b"],
    paths: [
      { path: "/x" },
      { path: "/x", type: "page" },
      { path: "/shop/%D9%85%DB%8C%D8%B2" },
    ],
  });
  assert.deepEqual(result.invalid, ["bad tag", "no-leading-slash"]);
});

test("chunkBatch splits by MAX_TARGETS and MAX_BODY_BYTES", () => {
  assert.deepEqual(chunkBatch({ tags: [], paths: [] }), []);

  const manyTags = Array.from({ length: 120 }, (_, i) => `tag:${i}`);
  const countChunks = chunkBatch({ tags: manyTags, paths: [] });
  assert.deepEqual(
    countChunks.map((c) => c.tags.length),
    [MAX_TARGETS, MAX_TARGETS, 20],
  );
  for (const chunk of countChunks) {
    assert.deepEqual(chunk.paths, []);
  }

  const persianTags = Array.from(
    { length: 40 },
    (_, i) => `${String(i).padStart(2, "0")}:${"م".repeat(197)}`,
  );
  const byteChunks = chunkBatch({ tags: persianTags, paths: [] });
  assert.ok(byteChunks.length > 1);
  for (const chunk of byteChunks) {
    assert.ok(Buffer.byteLength(JSON.stringify(chunk), "utf8") <= MAX_BODY_BYTES);
    assert.ok(chunk.tags.length + chunk.paths.length <= MAX_TARGETS);
  }
  assert.deepEqual(
    byteChunks.flatMap((c) => c.tags),
    persianTags,
  );
});

test("chunkBatch keeps expire with its tags", () => {
  const tags = Array.from({ length: 120 }, (_, i) =>
    i % 3 === 0 ? `${String(i).padStart(3, "0")}:${"م".repeat(196)}` : `tag:${i}`,
  );
  const expiring = tags.filter((_, i) => i % 2 === 0 || i > 100);
  const paths = Array.from({ length: 60 }, (_, i) => ({ path: `/p/${i}` }));

  for (const expire of [tags, expiring]) {
    const chunks = chunkBatch({ tags, paths, expire });

    for (const chunk of chunks) {
      const expected = chunk.tags.filter((tag) => expire.includes(tag));

      assert.ok(Buffer.byteLength(JSON.stringify(chunk)) <= MAX_BODY_BYTES);
      assert.ok(chunk.tags.length + chunk.paths.length <= MAX_TARGETS);
      assert.deepEqual(chunk.expire, expected.length > 0 ? expected : undefined);
      assert.equal("expire" in chunk, expected.length > 0);
    }

    assert.deepEqual(chunks.flatMap((chunk) => chunk.tags), tags);
    assert.deepEqual(chunks.flatMap((chunk) => chunk.paths), paths);
    assert.ok(chunks.some((chunk) => !("expire" in chunk)));
  }
});

test("chunkBatch measures a body to the byte", () => {
  // The same greedy split, but it writes the real body for each target.
  const split = ({ tags, paths, expire = [] }) => {
    const chunks = [];
    const targets = [
      ...tags.map((tag) => ["tags", tag]),
      ...paths.map((path) => ["paths", path]),
    ];

    for (const [key, target] of targets) {
      const chunk = structuredClone(chunks.at(-1) ?? { tags: [], paths: [] });

      chunk[key].push(target);

      if (key === "tags" && expire.includes(target)) {
        chunk.expire = [...(chunk.expire ?? []), target];
      }

      const fits =
        chunk.tags.length + chunk.paths.length <= MAX_TARGETS &&
        Buffer.byteLength(JSON.stringify(chunk)) <= MAX_BODY_BYTES;

      if (chunks.length > 0 && fits) {
        chunks[chunks.length - 1] = chunk;
      } else {
        chunks.push({
          tags: key === "tags" ? [target] : [],
          paths: key === "paths" ? [target] : [],
          ...(key === "tags" && expire.includes(target) && { expire: [target] }),
        });
      }
    }

    return chunks;
  };

  for (let length = 150; length <= 250; length++) {
    const tags = Array.from(
      { length: 60 },
      (_, i) => `${String(i).padStart(2, "0")}:${"a".repeat(length - (i % 3))}`,
    );
    const paths = Array.from({ length: 20 }, (_, i) => ({
      path: `/${"b".repeat(length + i)}`,
      ...(i % 2 === 0 && { type: "page" }),
    }));

    for (const expire of [undefined, tags, tags.slice(20, 40)]) {
      const batch = { tags, paths, ...(expire && { expire }) };

      assert.deepEqual(chunkBatch(batch), split(batch));
    }
  }
});
