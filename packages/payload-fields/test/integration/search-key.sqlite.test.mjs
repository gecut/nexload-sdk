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
      ],
      db: sqliteAdapter({
        client: {
          url: `file:${dbPath}`,
        },
      }),
      secret: "test-secret-must-be-at-least-32-chars-long!",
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
  } finally {
    await payload?.destroy?.();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
