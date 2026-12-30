import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { sqliteAdapter } from "@payloadcms/db-sqlite";

import { runModes } from "./cases.mjs";

test("SQLite integration", async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), "payload-revalidate-sqlite-"));

  try {
    await runModes(t, {
      dialect: "sqlite",
      createDb: (mode) =>
        sqliteAdapter({
          client: { url: `file:${path.join(directory, `${mode}.sqlite`)}` },
          transactionOptions: {},
        }),
    });
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
