import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { BasePayload, getPayload } from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createAfterCommitConfig } from "./fixture.mjs";

// Drizzle keeps the last pushed schema for the whole process and would skip the push for the next empty database.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

async function setup(t, { plugins, wrapDb = (db) => db } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "payload-hooks-install-"));
  t.after(() => rm(directory, { force: true, recursive: true }));

  return createAfterCommitConfig({
    db: wrapDb(
      sqliteAdapter({
        client: { url: `file:${path.join(directory, "db.sqlite")}` },
        transactionOptions: {},
      }),
    ),
    logger: createTestLogger().logger,
    plugins,
  });
}

const createOrder = (payload) =>
  payload.create({
    collection: "orders",
    data: { title: "order", status: "new" },
  });

test("a write works with disableOnInit", async (t) => {
  const { config, ran } = await setup(t);
  const payload = await new BasePayload().init({ config, disableOnInit: true });

  try {
    const { id } = await createOrder(payload);

    assert.deepEqual(ran, [`${id}:new`]);
  } finally {
    await payload.destroy();
  }
});

// The first adapter that Payload creates cannot connect.
function failFirstConnect(db) {
  let attempts = 0;

  return {
    ...db,
    init: (args) => {
      const adapter = db.init(args);
      const { connect } = adapter;
      adapter.connect = function (...rest) {
        attempts += 1;
        if (attempts === 1) return Promise.reject(new Error("not ready"));

        return connect.apply(this, rest);
      };

      return adapter;
    },
  };
}

test("a write works when getPayload is retried after a failed connect", async (t) => {
  const { config, ran } = await setup(t, { wrapDb: failFirstConnect });
  const key = `payload-hooks-retry-${Date.now()}`;

  await assert.rejects(getPayload({ config, key }), /not ready/);
  const payload = await getPayload({ config, key });

  try {
    const { id } = await createOrder(payload);

    assert.deepEqual(ran, [`${id}:new`]);
  } finally {
    await payload.destroy();
  }
});

test("a write works when one Payload object is initialized again after a failed connect", async (t) => {
  const { config, ran } = await setup(t, { wrapDb: failFirstConnect });
  const payload = new BasePayload();

  await assert.rejects(payload.init({ config }), /not ready/);
  await payload.init({ config });

  try {
    const { id } = await createOrder(payload);

    assert.deepEqual(ran, [`${id}:new`]);
  } finally {
    await payload.destroy();
  }
});

test("a write works when one Payload object is initialized again after destroy", async (t) => {
  const { config, ran } = await setup(t);
  const payload = await new BasePayload().init({ config });
  const first = await createOrder(payload);
  await payload.destroy();
  await payload.init({ config });

  try {
    const second = await createOrder(payload);

    assert.notEqual(second.id, first.id);
    assert.deepEqual(ran, [`${first.id}:new`, `${second.id}:new`]);
  } finally {
    await payload.destroy();
  }
});

test("a plugin listed later can write in its onInit before it calls the incoming one", async (t) => {
  const { config, ran } = await setup(t, {
    plugins: [
      (incoming) => ({
        ...incoming,
        onInit: async (payload) => {
          await createOrder(payload);
          await incoming.onInit?.(payload);
        },
      }),
    ],
  });
  const payload = await getPayload({
    config,
    key: `payload-hooks-later-plugin-${Date.now()}`,
  });

  try {
    const { docs } = await payload.find({ collection: "orders" });

    assert.equal(docs.length, 1);
    assert.deepEqual(ran, [`${docs[0].id}:new`]);
  } finally {
    await payload.destroy();
  }
});
