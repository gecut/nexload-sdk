import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { getPayload } from "payload";

import { createFixtureConfig } from "../fixtures/config.mjs";
import { runCases, startIntegrationServer } from "./cases.mjs";

test("SQLite integration", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "payload-revalidate-sqlite-"));
  let payloadInstance = null;
  const server = await startIntegrationServer(() => payloadInstance);
  const { logger } = createTestLogger();

  const { config, revalidator, downRevalidator } = await createFixtureConfig({
    db: sqliteAdapter({
      client: { url: `file:${path.join(directory, "db.sqlite")}` },
      transactionOptions: {},
    }),
    url: server.url,
    logger,
  });

  payloadInstance = await getPayload({
    key: `payload-revalidate-sqlite-${Date.now()}`,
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
    await rm(directory, { force: true, recursive: true });
  }
});
