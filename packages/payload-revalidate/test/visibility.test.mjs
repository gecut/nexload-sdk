import assert from "node:assert/strict";
import { test } from "node:test";

import { defaultIsPublic, resolveSnapshots } from "../dist/visibility.js";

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

const T1 = "2026-01-01T10:00:00.000Z";
const T2 = "2026-01-01T10:00:01.000Z";

/** One update, with the calls of the version reader. */
async function resolveUpdate({
  doc,
  previousDoc,
  main = null,
  versions = [],
  isPublic = defaultIsPublic,
}) {
  const reader = makeReadPublishedVersions(versions);
  const snapshots = await resolveSnapshots({
    operation: "update",
    doc,
    previousDoc,
    isPublic,
    readMain: makeReadMain(main).readMain,
    readPublishedVersions: reader.readPublishedVersions,
  });

  return { snapshots, versionReads: reader.calls };
}

test("a draft save of an unpublished document affects nothing", async () => {
  const result = await resolveUpdate({
    doc: { id: 1, _status: "draft", updatedAt: T2 },
    previousDoc: { id: 1, _status: "draft", updatedAt: T1 },
    main: { _status: "draft", updatedAt: T1 },
    versions: [{ id: 1, _status: "published", slug: "a" }],
  });

  assert.deepEqual(result, { snapshots: [], versionReads: 0 });
});

test("an unpublish has the time of the main row and gives the last published version", async () => {
  const live = { id: 1, _status: "published", slug: "a" };

  for (const updatedAt of [T2, new Date(T2)]) {
    const { snapshots } = await resolveUpdate({
      doc: { id: 1, _status: "draft", updatedAt: T2 },
      previousDoc: { id: 1, _status: "draft", updatedAt: T1 },
      main: { _status: "draft", updatedAt },
      versions: [live],
    });

    assert.deepEqual(snapshots, [live]);
  }
});

test("a main row that is newer than the document still gives the last published version", async () => {
  // Another hook wrote the main row again before ours ran.
  const live = { id: 1, _status: "published", slug: "a" };
  const { snapshots } = await resolveUpdate({
    doc: { id: 1, _status: "draft", updatedAt: T1 },
    previousDoc: { id: 1, _status: "draft", updatedAt: T1 },
    main: { _status: "draft", updatedAt: T2 },
    versions: [live],
  });

  assert.deepEqual(snapshots, [live]);
});

test("without updatedAt an unpublish is still found", async () => {
  const live = { id: 1, _status: "published", slug: "a" };

  for (const [docTime, mainTime] of [
    [undefined, undefined],
    [T2, undefined],
    [undefined, T1],
    [T2, null],
  ]) {
    const { snapshots } = await resolveUpdate({
      doc: { id: 1, _status: "draft", updatedAt: docTime },
      previousDoc: { id: 1, _status: "draft" },
      main: { _status: "draft", updatedAt: mainTime },
      versions: [live],
    });

    assert.deepEqual(snapshots, [live]);
  }
});

test("a draft save without a stored main row reads no versions", async () => {
  // The database gives null for a missing document and an empty object for a missing global.
  for (const main of [null, {}]) {
    const result = await resolveUpdate({
      doc: { _status: "draft", updatedAt: T2 },
      previousDoc: { _status: "draft", updatedAt: T1 },
      main,
    });

    assert.deepEqual(result, { snapshots: [], versionReads: 0 });
  }
});

test("a draft previousDoc is never the public version, whatever isPublic says", async () => {
  const doc = { id: 1, _status: "published", slug: "new", isActive: true };
  const old = { id: 1, _status: "published", slug: "old", isActive: true };
  const { snapshots } = await resolveUpdate({
    doc,
    previousDoc: { id: 1, _status: "draft", slug: "new", isActive: true },
    versions: [doc, old],
    isPublic: (d) => d.isActive === true,
  });

  assert.deepEqual(snapshots, [doc, old]);
});

test("a published previousDoc that a flag hides gives no snapshot", async () => {
  const doc = { id: 1, _status: "published", slug: "new", isActive: true };
  const result = await resolveUpdate({
    doc,
    previousDoc: { id: 1, _status: "published", slug: "old", isActive: false },
    versions: [doc],
    isPublic: (d) => d.isActive === true,
  });

  assert.deepEqual(result, { snapshots: [doc], versionReads: 0 });
});
