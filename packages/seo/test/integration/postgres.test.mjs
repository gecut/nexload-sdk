import { randomBytes } from "node:crypto";
import test from "node:test";

import { postgresAdapter } from "@payloadcms/db-postgres";
import { getPayload } from "payload";

import { runSeoCases } from "./cases.mjs";
import { createSeoFixtureConfig } from "./fixture.mjs";

const databaseURL = process.env.SEO_POSTGRES_URL;

function releasePoolHandles(payload) {
  for (const client of payload.db?.pool?._clients ?? []) {
    client.connection?.stream?.unref?.();
  }
}

async function open({ transactions = true, build = createSeoFixtureConfig, ...options } = {}) {
  const schemaName = `seo_${randomBytes(6).toString("hex")}`;
  const config = await build({
    ...options,
    db: postgresAdapter({
      pool: { connectionString: databaseURL, allowExitOnIdle: true },
      schemaName,
      push: true,
      // The Postgres adapter has transactions unless they are turned off.
      ...(transactions ? {} : { transactionOptions: false }),
    }),
  });
  let payload;

  async function close() {
    try {
      await payload.db.pool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    } finally {
      await payload.destroy();
      releasePoolHandles(payload);
    }
  }

  try {
    await getPayload({
      key: schemaName,
      config,
      // This runs before the `onInit` of the config, so a start that the config refuses can be cleaned up.
      onInit: (started) => {
        payload = started;
      },
    });
  } catch (err) {
    if (payload) {
      await close();
    }
    throw err;
  }

  return { payload, close };
}

test("Postgres integration", { skip: !databaseURL }, async (t) => {
  // Payload skips the schema push when the last boot of the process had the same schema, but each boot has a new one.
  process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

  await runSeoCases(t, open);
});
