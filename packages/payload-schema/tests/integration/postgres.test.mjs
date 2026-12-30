import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { getPayload } from "payload";

import { runSchemaCases } from "../fixtures/cases.mjs";
import { createFixtureConfig } from "../fixtures/config.mjs";

const databaseURL = process.env.PAYLOAD_SCHEMA_POSTGRES_URL;

test("Postgres", { skip: !databaseURL }, async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "payload-schema-postgres-"));
  const schemaName = `payload_schema_${Date.now()}`;
  let payload;

  try {
    const generatedTypesPath = path.join(directory, "payload-types.ts");
    const config = await createFixtureConfig({
      databaseAdapter: postgresAdapter({ pool: { connectionString: databaseURL }, schemaName }),
      generatedTypesPath,
      uploadDirectory: path.join(directory, "media"),
    });

    payload = await getPayload({ key: schemaName, config });
    await runSchemaCases({ t, config, payload, generatedTypesPath, idType: "number" });
  } finally {
    try {
      // A transaction that a case left open blocks the drop: fail instead of waiting for it.
      await payload?.db.pool.query(`SET lock_timeout = '10s'; DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    } finally {
      await payload?.destroy();
      await rm(directory, { force: true, recursive: true });
    }
  }
});
