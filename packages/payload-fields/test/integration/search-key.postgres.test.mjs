import assert from "node:assert/strict";
import test from "node:test";

import { toSearchQuery } from "@nexload-sdk/persian/text";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { buildConfig, getPayload } from "payload";

import { searchKeyField } from "../../dist/search/index.js";

const databaseURL = process.env.PAYLOAD_FIELDS_POSTGRES_URL;

// Words of random letters, the same on each run, so that Postgres cannot compress them.
function randomText(length) {
  const letters = "بپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی";
  let state = 1;
  let text = "";

  while (text.length < length) {
    state = (state * 48271) % 2147483647;
    text += text.length % 9 === 8 ? " " : letters[state % letters.length];
  }

  return text;
}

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
      {
        slug: "manuals",
        fields: [
          { name: "title", type: "text" },
          searchKeyField({ name: "searchKey", sources: ["title"], index: false }),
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

    // A B-tree row holds 2,704 bytes: a long key needs `index: false`.
    const title = randomText(4000);
    const manual = await payload.create({ collection: "manuals", data: { title } });
    await payload.create({ collection: "manuals", data: { title: "کتاب" } });

    assert.equal(manual.searchKey, title);

    const foundManuals = await payload.find({
      collection: "manuals",
      where: { searchKey: { like: toSearchQuery(title.slice(-17)) } },
    });

    assert.deepEqual(foundManuals.docs.map(({ id }) => id), [manual.id]);

    await assert.rejects(
      payload.create({ collection: "products", data: { title } }),
      (error) => /index row size/.test(`${error.message} ${error.cause?.message}`),
    );
    assert.equal((await payload.count({ collection: "products" })).totalDocs, 2);
  } finally {
    await payload.db.pool.query(`DROP SCHEMA "${schemaName}" CASCADE`);
    await payload.destroy();
  }
});
