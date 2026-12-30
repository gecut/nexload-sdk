import { randomBytes } from "node:crypto";
import test from "node:test";

import { postgresAdapter } from "@payloadcms/db-postgres";

import { runCases } from "./cases.mjs";
import { createOperationsFixture } from "./fixture.mjs";

const connectionString = process.env.PAYLOAD_OPERATIONS_POSTGRES_URL;

// The script is asked for by name, so it must not pass without a database.
if (!connectionString) {
  throw new Error("PAYLOAD_OPERATIONS_POSTGRES_URL is not set");
}

test("Payload with Postgres and typed operations", async (t) => {
  const schemaName = `operations_${randomBytes(6).toString("hex")}`;
  const fixture = await createOperationsFixture({
    db: postgresAdapter({ pool: { connectionString }, schemaName }),
    key: schemaName,
  });

  try {
    await runCases(t, fixture);
  } finally {
    await fixture.destroy();
  }
});
