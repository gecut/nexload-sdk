import process from "node:process";
import test from "node:test";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { drizzle } from "@payloadcms/db-postgres/drizzle/node-postgres";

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
    // An own connection, because there is no instance to ask when the boot failed after the schema push.
    dropDb: async (mode) => {
      const { $client: pool } = drizzle(databaseURL);

      try {
        await pool.query(
          `DROP SCHEMA IF EXISTS "${schemaName(mode)}" CASCADE`,
        );
      } finally {
        await pool.end();
      }
    },
  });
});
