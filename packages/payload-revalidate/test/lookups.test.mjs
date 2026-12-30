import assert from "node:assert/strict";
import { test } from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createTestRevalidator } from "../dist/testing.js";
import { makeReq } from "./fake-request.mjs";

const PUBLISHED = { _status: "published" };
const DRAFT = { _status: "draft" };

/** Changes the request that a Local API call gets, as `createLocalReq` of Payload does. */
function touchLikeLocalApi({ req, locale, depth }) {
  req.locale = locale ?? "fa";
  req.fallbackLocale = "fa";
  req.context = { ...req.context };
  req.query = req.query ?? {};
  req.query.depth = depth;
}

/** A request whose database and Local API record the arguments of each read and give the stored data. */
function makeLookups({
  main = null,
  versions = [],
  storedVersions = [],
  stored = versions.length,
  fail,
  ...overrides
} = {}) {
  const reads = [];
  const read = (name, result) => async (args) => {
    if (name.startsWith("find") && name.endsWith("ersions")) {
      touchLikeLocalApi(args);
    }

    reads.push({ name, ...args });
    await fail?.(name, args);

    return result;
  };
  const docs = { docs: versions.map((version) => ({ version })) };
  const req = makeReq({
    payload: {
      config: { localization: false },
      db: {
        findOne: read("findOne", main),
        findVersions: read("db.findVersions", {
          docs: storedVersions.map((version) => ({ version })),
        }),
        findGlobal: read("findGlobal", main),
        countVersions: read("countVersions", { totalDocs: stored }),
        countGlobalVersions: read("countGlobalVersions", { totalDocs: stored }),
      },
      findVersions: read("findVersions", docs),
      findGlobalVersions: read("findGlobalVersions", docs),
    },
    ...overrides,
  });

  return { reads, req };
}

const RULES = { tags: ({ doc }) => [`p:${doc.slug}`] };

/** Runs one update through the hook of a collection and through the hook of a global. */
const KINDS = {
  collection: {
    main: "findOne",
    versions: "findVersions",
    count: { name: "countVersions", where: { parent: { equals: 1 } } },
    meta: { collection: "products", id: 1 },
    run: (revalidator, req, { doc, previousDoc, max, rules = RULES, hasVersions = true }) =>
      revalidator.hooks("products", rules).afterChange[0]({
        doc,
        previousDoc,
        operation: "update",
        req,
        collection: {
          slug: "products",
          ...(hasVersions && { versions: { maxPerDoc: max } }),
        },
      }),
  },
  global: {
    main: "findGlobal",
    versions: "findGlobalVersions",
    count: { name: "countGlobalVersions", where: undefined },
    meta: { global: "settings" },
    run: (revalidator, req, { doc, previousDoc, max, rules = RULES, hasVersions = true }) =>
      revalidator.globalHooks("settings", rules).afterChange[0]({
        doc,
        previousDoc,
        req,
        global: { slug: "settings", ...(hasVersions && { versions: { max } }) },
      }),
  },
};

function setup() {
  const { logger, entries } = createTestLogger();
  const { revalidator, calls } = createTestRevalidator({ logger });

  return {
    calls,
    revalidator,
    failures: () => entries.filter((e) => e.event === "revalidate.hook.failed"),
    warnings: () => entries.filter((e) => e.level === "warn"),
  };
}

const publish = {
  doc: { id: 1, slug: "b", ...PUBLISHED },
  previousDoc: { id: 1, slug: "b", ...DRAFT },
};
const unpublish = {
  doc: { id: 1, slug: "b", ...DRAFT },
  previousDoc: { id: 1, slug: "b", ...DRAFT },
};

for (const [kind, { main, versions, count, meta, run }] of Object.entries(
  KINDS,
)) {
  test(`${kind}: a missing published version gives one warning when the history is full`, async () => {
    const { revalidator, warnings } = setup();
    const { reads, req } = makeLookups({
      versions: [{ slug: "b", ...PUBLISHED }],
      stored: 3,
    });

    await run(revalidator, req, { ...publish, max: 3 });

    assert.deepEqual(
      reads
        .filter(({ name }) => name.startsWith("count"))
        .map(({ name, where }) => ({ name, where })),
      [count],
    );
    assert.equal(warnings().length, 1);
    const { event, collection, global, id } = warnings()[0];
    assert.equal(event, "revalidate.version.pruned");
    assert.deepEqual({ collection, global, id }, {
      collection: undefined,
      global: undefined,
      id: undefined,
      ...meta,
    });
  });

  test(`${kind}: a history with room gives no warning, and one without a bound is not counted`, async () => {
    for (const [max, stored, counts] of [
      [3, 2, 1],
      [0, 200, 0],
    ]) {
      const { revalidator, warnings } = setup();
      const { reads, req } = makeLookups({ stored });

      await run(revalidator, req, { ...publish, max });

      assert.equal(
        reads.filter(({ name }) => name.startsWith("count")).length,
        counts,
      );
      assert.deepEqual(warnings(), []);
    }
  });

  test(`${kind}: a stored published version is found without a count`, async () => {
    const { revalidator, warnings } = setup();
    const { reads, req } = makeLookups({
      versions: [
        { slug: "b", ...PUBLISHED },
        { slug: "a", ...PUBLISHED },
      ],
      stored: 3,
    });

    await run(revalidator, req, { ...publish, max: 3 });

    assert.ok(!reads.some(({ name }) => name.startsWith("count")));
    assert.deepEqual(warnings(), []);
  });

  test(`${kind}: a failed count in a transaction fails the hook`, async () => {
    const { revalidator } = setup();
    const error = new Error("count failed");
    const { req } = makeLookups({
      transactionID: "tx-1",
      fail: (name) => {
        if (name.startsWith("count")) {
          throw error;
        }
      },
    });

    await assert.rejects(
      run(revalidator, req, { ...publish, max: 3 }),
      (err) => err === error,
    );
  });

  test(`${kind}: without a transaction a failed count costs a warning, and the targets are sent`, async () => {
    const { calls, failures, revalidator, warnings } = setup();
    const { req } = makeLookups({
      versions: [{ slug: "b", ...PUBLISHED }],
      fail: (name) => {
        if (name.startsWith("count")) {
          throw new Error("count failed");
        }
      },
    });

    await run(revalidator, req, { ...publish, max: 3 });
    await revalidator.flush();

    assert.deepEqual(calls.map(({ tags }) => tags), [["p:b"]]);
    assert.deepEqual(failures(), []);
    assert.deepEqual(
      warnings().map(({ event, err }) => [event, err.message]),
      [["revalidate.version.uncounted", "count failed"]],
    );
  });

  test(`${kind}: an own field _status without versions reads no versions`, async () => {
    const { calls, revalidator } = setup();
    // Payload rejects a version lookup for such a collection or global.
    const { reads, req } = makeLookups({
      main: DRAFT,
      transactionID: "tx-1",
      fail: (name) => {
        if (/versions$/i.test(name)) {
          throw new Error("no versions");
        }
      },
    });

    await run(revalidator, req, { ...publish, hasVersions: false });
    await run(revalidator, req, { ...unpublish, hasVersions: false });
    delete req.transactionID;
    await revalidator.flush();

    assert.deepEqual(calls.map(({ tags }) => tags), [["p:b"]]);
    assert.deepEqual(reads.map(({ name }) => name), [main]);
  });

  test(`${kind}: the read of the main row asks for the two fields it needs`, async () => {
    const { revalidator } = setup();
    const { reads, req } = makeLookups({ main: PUBLISHED });

    await run(revalidator, req, unpublish);

    assert.deepEqual(
      reads.map(({ name, select }) => ({ name, select })),
      [{ name: main, select: { _status: true, updatedAt: true } }],
    );
  });

  test(`${kind}: the version lookup counts nothing and reads no more versions than it needs`, async () => {
    const { calls, revalidator } = setup();

    for (const [change, limit, expected] of [
      [unpublish, 1, ["p:live"]],
      [publish, 2, ["p:b", "p:old"]],
    ]) {
      const { reads, req } = makeLookups({
        main: DRAFT,
        versions: [
          { slug: "live", ...PUBLISHED },
          { slug: "old", ...PUBLISHED },
        ].slice(0, limit),
      });

      await run(revalidator, req, change);
      await revalidator.flush();

      const { depth, pagination, sort, ...lookup } = reads.find(
        ({ name }) => name === versions,
      );
      assert.deepEqual(
        { depth, limit: lookup.limit, pagination, sort },
        { depth: 0, limit, pagination: false, sort: "-updatedAt" },
      );
      assert.deepEqual(calls.at(-1).tags, expected);
    }
  });

  test(`${kind}: a version lookup leaves the request as it was`, async () => {
    const { revalidator } = setup();
    const context = { from: "editor" };
    const query = { depth: "2", draft: "false" };
    const { reads, req } = makeLookups({
      context,
      fallbackLocale: false,
      locale: "en",
      query,
    });

    await run(revalidator, req, publish);

    assert.equal(reads.at(-1).name, versions);
    assert.equal(reads.at(-1).locale, "en");
    assert.equal(req.fallbackLocale, false);
    assert.equal(req.locale, "en");
    assert.equal(req.query, query);
    assert.deepEqual(query, { depth: "2", draft: "false" });
    assert.equal(req.context, context);
  });

  test(`${kind}: a version lookup adds no request field that was missing`, async () => {
    const { revalidator } = setup();
    const { req } = makeLookups();

    await run(revalidator, req, publish);

    assert.equal("locale" in req, false);
    assert.equal("fallbackLocale" in req, false);
    assert.equal("query" in req, false);
  });

  test(`${kind}: a rollback inside the lookup still clears the transaction of the request, and the hook fails`, async () => {
    const { calls, failures, revalidator } = setup();
    const error = new Error("lookup failed");
    const { req } = makeLookups({
      transactionID: "tx-1",
      fail: (_name, args) => {
        delete args.req.transactionID;
        throw error;
      },
    });

    await assert.rejects(run(revalidator, req, publish), (err) => err === error);
    assert.equal("transactionID" in req, false);
    await revalidator.flush();
    assert.equal(calls.length, 0);
    assert.equal(failures().length, 0, "the caller reports a failed save");
  });

  test(`${kind}: a failed read of the main row in a transaction fails the hook`, async () => {
    const { failures, revalidator } = setup();
    const error = new Error("lookup failed");
    const { req } = makeLookups({
      transactionID: "tx-1",
      fail: () => {
        throw error;
      },
    });

    await assert.rejects(
      run(revalidator, req, unpublish),
      (err) => err === error,
    );
    assert.equal(failures().length, 0);
  });

  test(`${kind}: without a transaction a failed lookup is logged and the hook returns the document`, async () => {
    // Without transactions, or when none could start, Payload leaves a promise on the request.
    const failedStart = Promise.reject(new Error("begin failed"));
    failedStart.catch(() => {});

    for (const transactionID of [undefined, Promise.resolve(null), failedStart]) {
      const { failures, revalidator } = setup();
      const { req } = makeLookups({
        transactionID,
        fail: () => {
          throw new Error("lookup failed");
        },
      });

      assert.equal(await run(revalidator, req, publish), publish.doc);
      assert.equal(failures().length, 1);
      assert.equal(failures()[0].err.message, "lookup failed");
    }
  });

  test(`${kind}: a lookup in a transaction whose ID is still a promise fails the hook`, async () => {
    const { revalidator } = setup();
    const { req } = makeLookups({
      transactionID: Promise.resolve("tx-1"),
      fail: () => {
        throw new Error("lookup failed");
      },
    });

    await assert.rejects(run(revalidator, req, publish), /lookup failed/);
  });

  test(`${kind}: a rule that throws never fails the save`, async () => {
    const boom = () => {
      throw new Error("boom");
    };

    for (const rules of [{ tags: boom }, { ...RULES, isPublic: boom }]) {
      const { failures, revalidator } = setup();
      const { req } = makeLookups({ transactionID: "tx-1" });

      assert.equal(
        await run(revalidator, req, { ...publish, rules }),
        publish.doc,
      );
      assert.equal(failures().length, 1);
      assert.equal(failures()[0].err.message, "boom");
      assert.equal(req.transactionID, "tx-1");
    }
  });
}

/** Runs one update of a collection with a localized slug, in the locale `fa`, and gives what follows. */
async function updateLocalized({ doc, previousDoc, versions, restores, slug, ...stored }) {
  const { calls, failures, revalidator } = setup();
  const { reads, req } = makeLookups({
    locale: "fa",
    versions,
    context: restores ? { isRestoringVersion: true } : {},
    ...stored,
  });

  req.payload.config.localization = {
    localeCodes: ["fa", "en"],
    defaultLocale: "fa",
  };
  await revalidator.hooks("guides", {
    tags: ({ doc: { id } }) => ["guides", `g:en:${id}`],
  }).afterChange[0]({
    doc: { id: 1, ...doc },
    previousDoc: { id: 1, ...previousDoc },
    operation: "update",
    req,
    collection: {
      slug: "guides",
      versions: { drafts: {}, maxPerDoc: 0 },
      flattenedFields: [{ name: "slug", localized: true, ...slug }],
    },
  });
  await revalidator.flush();

  return {
    expired: calls.map(({ expire }) => expire),
    failures: failures(),
    slugReads: reads.filter(
      ({ name, select }) =>
        name === "db.findVersions" || (name === "findOne" && select.slug),
    ),
  };
}

const overDraft = {
  doc: { slug: "fa", ...PUBLISHED },
  previousDoc: { slug: "fa", ...DRAFT },
  versions: [
    { slug: "fa", ...PUBLISHED },
    { slug: "fa", ...PUBLISHED },
  ],
};

for (const [name, previous, current, expected] of [
  ["a slug renamed in another locale", { fa: "fa", en: "a" }, { fa: "fa", en: "b" }, ["g:en:1"]],
  ["a slug removed in another locale", { fa: "fa", en: "a" }, { fa: "fa", en: null }, ["g:en:1"]],
  ["the same slugs", { fa: "fa", en: "a" }, { en: "a", fa: "fa" }, undefined],
  ["a first slug in another locale", { fa: "fa", en: null }, { fa: "fa", en: "b" }, undefined],
  ["a locale without a stored value", { fa: "fa" }, { fa: "fa", en: null }, undefined],
]) {
  test(`publish over a draft, ${name}: tags with only the ID ${expected ? "expire" : "stay on max"}`, async () => {
    const { expired, slugReads } = await updateLocalized({
      ...overDraft,
      main: { slug: current },
      storedVersions: [{ slug: current }, { slug: previous }],
    });

    assert.deepEqual(expired, [expected]);
    assert.deepEqual(
      slugReads.map(({ select }) => select),
      [{ slug: true }, { version: { slug: true } }],
    );
  });
}

test("restore over a published document: the slugs of all locales are compared with the ones before it", async () => {
  for (const [en, expected] of [
    ["b", ["g:en:1"]],
    ["a", undefined],
  ]) {
    // Without drafts there is no `_status`, and the versions cannot be asked for published ones.
    for (const status of [PUBLISHED, {}]) {
      const { expired, slugReads } = await updateLocalized({
        restores: true,
        doc: { slug: "fa", ...status },
        previousDoc: { slug: { fa: "fa", en: "a" }, ...status },
        main: { slug: { fa: "fa", en } },
      });

      assert.deepEqual(expired, [expected]);
      assert.deepEqual(
        slugReads.map(({ name }) => name),
        ["findOne"],
      );
    }
  }
});

test("an ordinary save inside the hooks of a restore is not taken for the restore", async () => {
  // Payload leaves the flag in the context, which a nested call with the same request copies.
  const { expired, slugReads } = await updateLocalized({
    restores: true,
    doc: { slug: "fa", ...PUBLISHED },
    previousDoc: { slug: "fa", ...PUBLISHED },
    main: { slug: { fa: "fa", en: "a" } },
  });

  assert.deepEqual(expired, [undefined]);
  assert.deepEqual(slugReads, []);
});

test("the slugs of all locales are read only when another locale can change", async () => {
  for (const change of [
    // A write to a published document changes the locale of the request only.
    { doc: { slug: "fa", ...PUBLISHED }, previousDoc: { slug: "fa", ...PUBLISHED } },
    { ...overDraft, slug: { localized: false } },
    // The rules and the comparison get all locales already.
    { ...overDraft, locale: "all" },
    // The document was not public before.
    { ...overDraft, versions: [] },
  ]) {
    const { expired, slugReads } = await updateLocalized(change);

    assert.deepEqual(expired, [undefined]);
    assert.deepEqual(slugReads, []);
  }
});

test("a failed read of the slugs in a transaction fails the hook", async () => {
  const error = new Error("lookup failed");

  for (const failing of ["findOne", "db.findVersions"]) {
    await assert.rejects(
      updateLocalized({
        ...overDraft,
        main: { slug: { fa: "fa" } },
        transactionID: "tx-1",
        fail: (name) => {
          if (name === failing) {
            throw error;
          }
        },
      }),
      (err) => err === error,
    );
  }
});
