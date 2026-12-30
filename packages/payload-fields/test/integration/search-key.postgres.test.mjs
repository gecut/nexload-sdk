import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { toSearchIndexText, toSearchQuery } from "@nexload-sdk/persian/text";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { getPayload } from "payload";

import { randomText } from "../fixtures/cases.mjs";
import { fieldsConfig } from "../fixtures/config.mjs";

const databaseURL = process.env.PAYLOAD_FIELDS_POSTGRES_URL;

test("Postgres reads the escape of a search query and refuses a long key with an index, and the README rebuilds old keys", { skip: !databaseURL }, async () => {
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

    // The statement of the README gives the keys of an older version the form of this one.
    const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
    const [rebuild] = /^ *UPDATE products[^;]+;/m.exec(readme) ?? assert.fail("no statement");
    const sources = {
      "آینه بغل ۲۰۶": "آینه بغل 206", "مؤسسۀ خیریه": "مؤسسۀ خیریه", "پائیز أحمد إیران ٱلله": "پائیز أحمد إیران ٱلله",
      "سـلام زكاة": "سـلام زکاة", "رایگان ـ ویژه": "رایگان ـ ویژه", "ـ": "ـ", "کلاه پشمی": "کلاه پشمی",
    };
    const ids = [];

    for (const [title, oldKey] of Object.entries(sources)) {
      const { id } = await payload.create({ collection: "products", data: { title } });
      ids.push(id);
      await payload.db.pool.query(`UPDATE "${schemaName}".products SET search_key = $1 WHERE id = $2`, [oldKey, id]);
    }
    const { rowCount } = await payload.db.pool.query(rebuild.replace("UPDATE products", `UPDATE "${schemaName}".products`));
    assert.equal(rowCount, ids.length - 1);
    const { rows } = await payload.db.pool.query(`SELECT search_key FROM "${schemaName}".products WHERE id = ANY($1) ORDER BY id`, [ids]);
    assert.deepEqual(rows.map((row) => row.search_key), Object.keys(sources).map((title) => toSearchIndexText(title)));
  } finally {
    try {
      await payload.db.pool.query(`SET lock_timeout = '10s'; DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    } finally {
      await payload.destroy();
    }
  }
});
