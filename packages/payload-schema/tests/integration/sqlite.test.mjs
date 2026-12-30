import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { getPayload } from "payload";

import { runSchemaCases } from "../fixtures/cases.mjs";
import { createFixtureConfig } from "../fixtures/config.mjs";

test("SQLite", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "payload-schema-sqlite-"));
  let payload;

  try {
    const generatedTypesPath = path.join(directory, "payload-types.ts");
    const config = await createFixtureConfig({
      databaseAdapter: sqliteAdapter({ client: { url: `file:${path.join(directory, "db.sqlite")}` } }),
      generatedTypesPath,
      uploadDirectory: path.join(directory, "media"),
    });

    payload = await getPayload({ key: `payload-schema-${Date.now()}`, config });
    await runSchemaCases({ t, config, payload, generatedTypesPath, idType: "number" });
  } finally {
    await payload?.destroy();
    await rm(directory, { force: true, recursive: true });
  }
});
