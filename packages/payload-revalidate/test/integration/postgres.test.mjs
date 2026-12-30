import process from "node:process";
import test from "node:test";

import { postgresAdapter } from "@payloadcms/db-postgres";

import { runModes } from "./cases.mjs";

const databaseURL = process.env.PAYLOAD_REVALIDATE_POSTGRES_URL;

test("Postgres integration", { skip: !databaseURL }, async (t) => {
  const run = `payload_revalidate_${Date.now()}`;
  const schemaName = (mode) => `${run}_${mode}`;

  await runModes(t, {
    dialect: "postgres",
    createDb: (mode) =>
      postgresAdapter({
        pool: { connectionString: databaseURL },
        schemaName: schemaName(mode),
      }),
    dropDb: (payload, mode) =>
      payload?.db.pool.query(
        `DROP SCHEMA IF EXISTS "${schemaName(mode)}" CASCADE`,
      ),
  });
});
