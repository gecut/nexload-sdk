import assert from "node:assert/strict";
import test from "node:test";

import { toSearchQuery } from "@nexload-sdk/persian/text";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { getPayload } from "payload";

import { randomText } from "../fixtures/cases.mjs";
import { fieldsConfig } from "../fixtures/config.mjs";

const databaseURL = process.env.PAYLOAD_FIELDS_POSTGRES_URL;

test("Postgres reads the escape of a search query and refuses a long key with an index", { skip: !databaseURL }, async () => {
  // The other Postgres suite runs at the same time and takes its names from the same clock.
  const schemaName = `payload_fields_key_${Date.now()}`;
  const payload = await getPayload({
    key: schemaName,
    config: await fieldsConfig("searchKey", { db: postgresAdapter({ pool: { connectionString: databaseURL }, schemaName }) }),
  });

  try {
    const withPercent = await payload.create({ collection: "products", data: { title: "50% off" } });
    await payload.create({ collection: "products", data: { title: "50 off" } });

    const found = await payload.find({ collection: "products", where: { searchKey: { like: toSearchQuery("50%") } } });
    assert.deepEqual(found.docs.map(({ id }) => id), [withPercent.id]);

    // A B-tree row holds 2,704 bytes: a long key needs `index: false`.
    const title = randomText(4000);

    await assert.rejects(
      payload.create({ collection: "products", data: { title } }),
      (error) => /index row size/.test(`${error.message} ${error.cause?.message}`),
    );
    assert.equal((await payload.count({ collection: "products" })).totalDocs, 2);
  } finally {
    try {
      await payload.db.pool.query(`SET lock_timeout = '10s'; DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    } finally {
      await payload.destroy();
    }
  }
});
