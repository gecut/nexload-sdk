import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { sqliteAdapter } from "@payloadcms/db-sqlite";

import { runCases } from "./cases.mjs";
import { createOperationsFixture } from "./fixture.mjs";

test("Payload with SQLite and typed operations", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "payload-sqlite-test-"));
  let fixture;

  try {
    fixture = await createOperationsFixture({
      db: sqliteAdapter({ client: { url: `file:${path.join(directory, "test.db")}` } }),
      key: path.basename(directory),
    });

    await runCases(t, fixture);
  } finally {
    await fixture?.destroy();
    fs.rmSync(directory, { force: true, recursive: true });
  }
});
