import test from "node:test";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { getPayload } from "payload";

import { fieldsCases } from "../fixtures/cases.mjs";
import { fieldsConfig, separateBootOutput } from "../fixtures/config.mjs";

const databaseURL = process.env.PAYLOAD_FIELDS_POSTGRES_URL;

async function boot(t, name) {
  const schemaName = `payload_fields_${Date.now()}`;
  let payload;

  t.after(async () => {
    try {
      // A transaction that a case left open blocks the drop: fail instead of waiting for it.
      await payload?.db.pool.query(`SET lock_timeout = '10s'; DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    } finally {
      await payload?.destroy();
    }
  });
  await separateBootOutput();
  payload = await getPayload({
    key: schemaName,
    config: await fieldsConfig(name, { db: postgresAdapter({ pool: { connectionString: databaseURL }, schemaName }) }),
  });

  return payload;
}

test("Postgres", { skip: !databaseURL }, (t) => fieldsCases(t, boot));
