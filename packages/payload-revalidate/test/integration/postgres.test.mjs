import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { postgresAdapter } from "@payloadcms/db-postgres";
import { getPayload } from "payload";

import { createFixtureConfig } from "../fixtures/config.mjs";
import { runCases, startIntegrationServer } from "./cases.mjs";

const databaseURL = process.env.PAYLOAD_REVALIDATE_POSTGRES_URL;

test("Postgres integration", { skip: !databaseURL }, async (t) => {
  let payloadInstance = null;
  const server = await startIntegrationServer(() => payloadInstance);
  const { logger } = createTestLogger();
  const schemaName = `payload_revalidate_${Date.now()}`;

  const { config, revalidator, downRevalidator } = await createFixtureConfig({
    db: postgresAdapter({
      pool: { connectionString: databaseURL },
      schemaName,
    }),
    url: server.url,
    logger,
  });

  payloadInstance = await getPayload({
    key: schemaName,
    config,
  });

  try {
    await runCases(t, {
      payload: payloadInstance,
      revalidator,
      downRevalidator,
      server,
    });
  } finally {
    await revalidator.flush();
    await downRevalidator.flush();
    await payloadInstance.destroy();
    await server.close();
  }
});
