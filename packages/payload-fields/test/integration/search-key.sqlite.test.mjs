import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { toSearchQuery } from "@nexload-sdk/persian/text";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { buildConfig, getPayload } from "payload";

import { searchKeyField } from "../../dist/search/index.js";

test("SQLite integration for searchKeyField", async () => {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "payload-fields-search-sqlite-"),
  );
  const dbPath = path.join(tempDir, "test.db");

  let payload;
  try {
    const config = await buildConfig({
      collections: [
        {
          slug: "products",
          fields: [
            { name: "title", type: "text" },
            { name: "sku", type: "text" },
            { name: "note", type: "text" },
            searchKeyField({ name: "searchKey", sources: ["title", "sku"] }),
          ],
        },
        {
          slug: "grouped-products",
          fields: [
            { name: "title", type: "text" },
            {
              name: "meta",
              type: "group",
              fields: [
                { name: "title", type: "text" },
                { name: "sku", type: "text" },
                { name: "note", type: "text" },
                searchKeyField({ name: "searchKey", sources: ["title", "sku"] }),
              ],
            },
          ],
        },
      ],
      db: sqliteAdapter({
        client: {
          url: `file:${dbPath}`,
        },
      }),
      secret: "test-secret-must-be-at-least-32-chars-long!",
      typescript: { autoGenerate: false },
    });

    payload = await getPayload({ config });

    const created = await payload.create({
      collection: "products",
      data: {
        title: "میز ‌ تحریر",
        sku: "۱۲۳",
        searchKey: "hacked-value",
      },
    });

    assert.equal(created.searchKey, "میز تحریر 123");

    const updated = await payload.update({
      collection: "products",
      id: created.id,
      data: {
        note: "updated note",
        searchKey: "another-hack",
      },
    });

    assert.equal(updated.searchKey, "میز تحریر 123");

    const found = await payload.find({
      collection: "products",
      where: {
        searchKey: {
          like: toSearchQuery("تحرير ۱۲۳"),
        },
      },
    });

    assert.equal(found.docs.length, 1);
    assert.equal(found.docs[0].id, created.id);

    // Group field case
    const groupedCreated = await payload.create({
      collection: "grouped-products",
      data: {
        title: "root-ignored",
        meta: {
          title: "كتاب",
          sku: "۱۲",
          searchKey: "hacked-value",
        },
      },
    });

    assert.equal(groupedCreated.meta.searchKey, "کتاب 12");

    const groupedUpdated = await payload.update({
      collection: "grouped-products",
      id: groupedCreated.id,
      data: {
        meta: {
          note: "updated note",
        },
      },
    });

    assert.equal(groupedUpdated.meta.searchKey, "کتاب 12");

    const groupedCleared = await payload.update({
      collection: "grouped-products",
      id: groupedCreated.id,
      data: {
        meta: {
          title: null,
        },
      },
    });

    assert.equal(groupedCleared.meta.searchKey, "12");

    const groupedFound = await payload.find({
      collection: "grouped-products",
      where: {
        "meta.searchKey": {
          like: toSearchQuery("۱۲"),
        },
      },
    });

    assert.equal(groupedFound.docs.length, 1);
    assert.equal(groupedFound.docs[0].id, groupedCreated.id);
  } finally {
    await payload?.destroy?.();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
