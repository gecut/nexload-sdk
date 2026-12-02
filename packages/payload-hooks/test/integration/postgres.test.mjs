import assert from "node:assert/strict";
import process from "node:process";
import test from "node:test";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { getPayload } from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { createAfterCommitConfig } from "./fixture.mjs";

const databaseURL = process.env.PAYLOAD_HOOKS_POSTGRES_URL;

test("Postgres integration", { skip: !databaseURL }, async (t) => {
  const { logger } = createTestLogger();
  const schemaName = `payload_hooks_${Date.now()}`;

  const { config, ran } = await createAfterCommitConfig({
    db: postgresAdapter({
      pool: { connectionString: databaseURL },
      schemaName,
    }),
    logger,
    failAfterRegister: true,
  });

  const payload = await getPayload({
    key: schemaName,
    config,
  });

  try {
    await t.test("runs after a committed create", async () => {
      ran.length = 0;

      const created = await payload.create({
        collection: "orders",
        data: { title: "pg-order-1", status: "new" },
      });

      assert.deepEqual(ran, [`${created.id}:new`]);
    });

    await t.test("skips a rolled-back update", async () => {
      const created = await payload.create({
        collection: "orders",
        data: { title: "pg-order-2", status: "ok" },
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
  } finally {
    await payload.db.pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await payload.destroy();
  }
});
