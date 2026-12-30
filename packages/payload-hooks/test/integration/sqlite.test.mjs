import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";

import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { commitTransaction, getPayload } from "payload";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import {
  createOrder,
  openTransaction,
  runCases,
  storedTitles,
} from "./cases.mjs";
import { createAfterCommitConfig } from "./fixture.mjs";

// Drizzle keeps the last pushed schema for the whole process and would skip the push for the next empty database.
process.env.PAYLOAD_FORCE_DRIZZLE_PUSH = "true";

/** Gives `createDb` for a database file that is removed after the test. */
async function databaseFile(t) {
  const directory = await mkdtemp(
    path.join(tmpdir(), "payload-hooks-sqlite-"),
  );
  t.after(() => rm(directory, { force: true, recursive: true }));

  return ({ transactions }) =>
    sqliteAdapter({
      client: { url: `file:${path.join(directory, "db.sqlite")}` },
      ...(transactions && { transactionOptions: {} }),
    });
}

test("SQLite integration", async (t) => {
  await runCases(t, { createDb: await databaseFile(t), dialect: "sqlite" });
});

// On its own database: the libSQL driver can keep a lock for a while after a BEGIN that failed.
test("a second transaction that cannot begin leaves the first one alone", async (t) => {
  const createDb = await databaseFile(t);
  const { config, ran } = await createAfterCommitConfig({
    db: createDb({ transactions: true }),
    logger: createTestLogger().logger,
  });
  const payload = await getPayload({
    config,
    key: `payload-hooks-sqlite-busy-${Date.now()}`,
  });

  try {
    const { req } = await openTransaction(payload);
    const { id } = await createOrder(
      payload,
      { title: "only-writer", status: "new" },
      req,
    );

    await assert.rejects(openTransaction(payload), /SQLITE_BUSY/);
    assert.deepEqual(ran, []);
    await commitTransaction(req);

    assert.deepEqual(ran, [`${id}:new`]);
    assert.deepEqual(await storedTitles(payload, "only-writer"), [
      "only-writer",
    ]);
  } finally {
    await payload.destroy();
  }
});
