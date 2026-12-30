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
function makeLookups({ main = null, versions = [], fail, ...overrides } = {}) {
  const reads = [];
  const read = (name, result) => async (args) => {
    if (name.endsWith("ersions")) {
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
        findGlobal: read("findGlobal", main),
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
    run: (revalidator, req, { doc, previousDoc, rules = RULES }) =>
      revalidator.hooks("products", rules).afterChange[0]({
        doc,
        previousDoc,
        operation: "update",
        req,
        collection: { slug: "products" },
      }),
  },
  global: {
    main: "findGlobal",
    versions: "findGlobalVersions",
    run: (revalidator, req, { doc, previousDoc, rules = RULES }) =>
      revalidator.globalHooks("settings", rules).afterChange[0]({
        doc,
        previousDoc,
        req,
        global: { slug: "settings" },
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

for (const [kind, { main, versions, run }] of Object.entries(KINDS)) {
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
