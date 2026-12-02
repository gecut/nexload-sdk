import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setImmediate } from "node:timers";

import { sqliteAdapter } from "@payloadcms/db-sqlite";
import {
  commitTransaction,
  createLocalReq,
  getPayload,
  initTransaction,
  killTransaction,
} from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createAfterCommitConfig } from "./fixture.mjs";

test("SQLite integration", async (t) => {
  const directory = await mkdtemp(
    path.join(tmpdir(), "payload-hooks-sqlite-"),
  );
  const { logger } = createTestLogger();

  const { config, ran } = await createAfterCommitConfig({
    db: sqliteAdapter({
      client: { url: `file:${path.join(directory, "db.sqlite")}` },
      transactionOptions: {},
    }),
    logger,
    failAfterRegister: true,
  });

  const payload = await getPayload({
    key: `payload-hooks-sqlite-${Date.now()}`,
    config,
  });

  try {
    await t.test("runs after a committed create", async () => {
      ran.length = 0;

      const created = await payload.create({
        collection: "orders",
        data: { title: "order-1", status: "new" },
      });

      assert.deepEqual(ran, [`${created.id}:new`]);
    });

    await t.test("skips a rolled-back update", async () => {
      const created = await payload.create({
        collection: "orders",
        data: { title: "order-2", status: "ok" },
      });
      ran.length = 0;

      await assert.rejects(
        payload.update({
          collection: "orders",
          id: created.id,
          data: { status: "fail" },
        }),
        /later hook failed/,
      );

      assert.deepEqual(ran, []);

      const stored = await payload.findByID({
        collection: "orders",
        id: created.id,
      });
      assert.equal(stored.status, "ok");
    });

    await t.test("dedupes within one transaction", async () => {
      const created = await payload.create({
        collection: "orders",
        data: { title: "order-3", status: "init" },
      });
      ran.length = 0;

      const req = await createLocalReq({}, payload);
      await initTransaction(req);

      await payload.update({
        collection: "orders",
        id: created.id,
        data: { status: "a" },
        req,
      });
      await payload.update({
        collection: "orders",
        id: created.id,
        data: { status: "b" },
        req,
      });

      assert.deepEqual(ran, []);

      await commitTransaction(req);

      assert.deepEqual(ran, [`${created.id}:b`]);
    });

    await t.test("rollback of a shared transaction drops all", async () => {
      const created = await payload.create({
        collection: "orders",
        data: { title: "order-4", status: "init" },
      });
      ran.length = 0;

      const req = await createLocalReq({}, payload);
      await initTransaction(req);

      await payload.update({
        collection: "orders",
        id: created.id,
        data: { status: "a" },
        req,
      });
      await payload.update({
        collection: "orders",
        id: created.id,
        data: { status: "b" },
        req,
      });

      await killTransaction(req);

      assert.deepEqual(ran, []);
    });
  } finally {
    await payload.destroy();
  }

  try {
    await t.test("runs immediately without transactions", async () => {
      const noTx = await createAfterCommitConfig({
        db: sqliteAdapter({
          client: { url: `file:${path.join(directory, "db.sqlite")}` },
        }),
        logger,
      });

      const noTxPayload = await getPayload({
        key: `payload-hooks-sqlite-notx-${Date.now()}`,
        config: noTx.config,
      });

      try {
        const created = await noTxPayload.create({
          collection: "orders",
          data: { title: "order-5", status: "direct" },
        });

        await new Promise((resolve) => setImmediate(resolve));

        assert.deepEqual(noTx.ran, [`${created.id}:direct`]);
      } finally {
        await noTxPayload.destroy();
      }
    });
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
