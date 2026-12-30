import assert from "node:assert/strict";
import test from "node:test";

import { toSearchQuery } from "@nexload-sdk/persian/text";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { buildConfig, getPayload } from "payload";

import { searchKeyField } from "../../dist/search/index.js";

const databaseURL = process.env.PAYLOAD_FIELDS_POSTGRES_URL;

test("Postgres integration for searchKeyField literal LIKE wildcards", { skip: !databaseURL }, async () => {
  const schemaName = `payload_fields_${Date.now()}`;

  const config = await buildConfig({
    collections: [
      {
        slug: "products",
        fields: [
          { name: "title", type: "text" },
          searchKeyField({ name: "searchKey", sources: ["title"] }),
        ],
      },
    ],
    db: postgresAdapter({
      pool: { connectionString: databaseURL },
      schemaName,
    }),
    secret: "test-secret-must-be-at-least-32-chars-long!",
    typescript: { autoGenerate: false },
  });

  const payload = await getPayload({
    key: schemaName,
    config,
  });

  try {
    const withPercent = await payload.create({
      collection: "products",
      data: { title: "50% off" },
    });

    await payload.create({
      collection: "products",
      data: { title: "50 off" },
    });

    const found = await payload.find({
      collection: "products",
      where: {
        searchKey: {
          like: toSearchQuery("50%"),
        },
      },
    });

    assert.equal(found.docs.length, 1);
    assert.equal(found.docs[0].id, withPercent.id);
  } finally {
    await payload.destroy();
  }
});
