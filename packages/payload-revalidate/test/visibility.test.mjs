import assert from "node:assert/strict";
import { test } from "node:test";

import { defaultIsPublic, resolveSnapshots } from "../dist/visibility.mjs";

function makeReadMain(result) {
  let calls = 0;

  return {
    get calls() {
      return calls;
    },
    readMain: async () => {
      calls += 1;
      return result;
    },
  };
}

function makeReadPublishedVersions(result = []) {
  let calls = 0;

  return {
    get calls() {
      return calls;
    },
    readPublishedVersions: async () => {
      calls += 1;
      return result;
    },
  };
}

test("draft save on new doc resolves to empty", async () => {
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "create",
    doc: { id: 1, _status: "draft" },
    previousDoc: undefined,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, []);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("autosave over live doc reads main once and resolves to empty", async () => {
  const reader = makeReadMain({ id: 1, _status: "published" });
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc: { id: 1, _status: "draft" },
    previousDoc: { id: 1, _status: "published" },
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, []);
  assert.equal(reader.calls, 1);
  assert.equal(versionsReader.calls, 0);
});

test("unpublish reads main and resolves to previousDoc", async () => {
  const previousDoc = { id: 1, _status: "published", slug: "a" };
  const reader = makeReadMain({ id: 1, _status: "draft" });
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc: { id: 1, _status: "draft", slug: "a" },
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [previousDoc]);
  assert.equal(reader.calls, 1);
  assert.equal(versionsReader.calls, 0);
});

test("create published resolves to doc", async () => {
  const doc = { id: 1, _status: "published", slug: "a" };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "create",
    doc,
    previousDoc: undefined,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [doc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("create with empty object previousDoc treats it as undefined", async () => {
  const doc = { id: 1, _status: "published", slug: "a" };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "create",
    doc,
    previousDoc: {},
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [doc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("update public to public with slug change resolves to doc and previousDoc", async () => {
  const doc = { id: 1, _status: "published", slug: "b" };
  const previousDoc = { id: 1, _status: "published", slug: "a" };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [doc, previousDoc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("trash sets deletedAt and resolves to previousDoc", async () => {
  const doc = {
    id: 1,
    _status: "published",
    slug: "a",
    deletedAt: "2026-11-28T00:00:00.000Z",
  };
  const previousDoc = { id: 1, _status: "published", slug: "a" };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [previousDoc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("restore from trash resolves to doc", async () => {
  const doc = { id: 1, _status: "published", slug: "a", deletedAt: null };
  const previousDoc = {
    id: 1,
    _status: "published",
    slug: "a",
    deletedAt: "2026-11-28T00:00:00.000Z",
  };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [doc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("hard delete public resolves to doc", async () => {
  const doc = { id: 1, _status: "published", slug: "a" };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "delete",
    doc,
    previousDoc: undefined,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [doc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("collection without drafts is public by default", async () => {
  const doc = { id: 1, slug: "about" };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "create",
    doc,
    previousDoc: undefined,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [doc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("custom isPublic flip true to false resolves to previousDoc", async () => {
  const doc = { id: 1, isActive: false };
  const previousDoc = { id: 1, isActive: true };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions();
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: (d) => d.isActive === true,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [previousDoc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 0);
});

test("publish after renamed draft reads published versions and resolves doc plus second newest", async () => {
  const doc = { id: 1, _status: "published", slug: "b" };
  const previousDoc = { id: 1, _status: "draft", slug: "b" };
  const oldPublished = { id: 1, _status: "published", slug: "a" };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions([doc, oldPublished]);
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [doc, oldPublished]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 1);
});

test("first publish from draft reads published versions and resolves only doc", async () => {
  const doc = { id: 1, _status: "published", slug: "a" };
  const previousDoc = { id: 1, _status: "draft", slug: "a" };
  const reader = makeReadMain(null);
  const versionsReader = makeReadPublishedVersions([doc]);
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [doc]);
  assert.equal(reader.calls, 0);
  assert.equal(versionsReader.calls, 1);
});

test("draft save after prior draft over live doc reads main once and skips versions", async () => {
  const doc = { id: 1, _status: "draft", slug: "b" };
  const previousDoc = { id: 1, _status: "draft", slug: "b" };
  const reader = makeReadMain({ id: 1, _status: "published", slug: "a" });
  const versionsReader = makeReadPublishedVersions([
    { id: 1, _status: "published", slug: "a" },
  ]);
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, []);
  assert.equal(reader.calls, 1);
  assert.equal(versionsReader.calls, 0);
});

test("unpublish after draft reads main and published versions and resolves newest published", async () => {
  const doc = { id: 1, _status: "draft", slug: "b" };
  const previousDoc = { id: 1, _status: "draft", slug: "b" };
  const lastPublished = { id: 1, _status: "published", slug: "c" };
  const reader = makeReadMain({ id: 1, _status: "draft", slug: "b" });
  const versionsReader = makeReadPublishedVersions([lastPublished]);
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, [lastPublished]);
  assert.equal(reader.calls, 1);
  assert.equal(versionsReader.calls, 1);
});

test("unpublish after draft with no published versions resolves to empty", async () => {
  const doc = { id: 1, _status: "draft", slug: "b" };
  const previousDoc = { id: 1, _status: "draft", slug: "b" };
  const reader = makeReadMain({ id: 1, _status: "draft", slug: "b" });
  const versionsReader = makeReadPublishedVersions([]);
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic: defaultIsPublic,
    readMain: reader.readMain,
    readPublishedVersions: versionsReader.readPublishedVersions,
  });

  assert.deepEqual(snapshots, []);
  assert.equal(reader.calls, 1);
  assert.equal(versionsReader.calls, 1);
});
