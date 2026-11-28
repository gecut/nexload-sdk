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
} from "../dist/wire.mjs";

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
  assert.deepEqual(normalizePath("/blog/[...slug]"), {
    path: "/blog/[...slug]",
  });
  assert.deepEqual(normalizePath("/docs/[[...slug]]"), {
    path: "/docs/[[...slug]]",
  });
  assert.equal(normalizePath("shop"), null);
  assert.equal(normalizePath("/%E0%A4%A"), null);
  assert.deepEqual(normalizePath("/a b"), { path: "/a%20b" });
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
