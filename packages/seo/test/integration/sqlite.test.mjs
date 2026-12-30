import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { getPayload } from "payload";

import { runSeoCases } from "./cases.mjs";
import { createSeoFixtureConfig } from "./fixture.mjs";

async function open({ transactions = true, build = createSeoFixtureConfig, ...options } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "nexload-seo-sqlite-"));
  const config = await build({
    ...options,
    db: sqliteAdapter({
      client: { url: `file:${path.join(directory, "db.sqlite")}` },
      // The SQLite adapter has transactions only when it gets options for them.
      ...(transactions ? { transactionOptions: {} } : {}),
    }),
  });
  const payload = await getPayload({ key: `nexload-seo-sqlite-${randomUUID()}`, config });

  return {
    payload,
    async close() {
      await payload.destroy();
      await rm(directory, { force: true, recursive: true });
    },
  };
}

test("SQLite integration", async (t) => {
  // Payload skips the schema push when the last boot of the process had the same schema, but each boot has a new file.
  process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

  await runSeoCases(t, open);
});
