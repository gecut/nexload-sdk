import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { sqliteAdapter } from "@payloadcms/db-sqlite";
import { getPayload } from "payload";

import { fieldsCases } from "../fixtures/cases.mjs";
import { fieldsConfig, separateBootOutput } from "../fixtures/config.mjs";

async function boot(t, name) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), `payload-fields-${name}-`));
  let payload;

  t.after(async () => {
    await payload?.destroy();
    fs.rmSync(directory, { force: true, recursive: true });
  });
  await separateBootOutput();
  payload = await getPayload({
    key: directory,
    config: await fieldsConfig(name, { db: sqliteAdapter({ client: { url: `file:${path.join(directory, "test.db")}` } }) }),
  });

  return payload;
}

test("SQLite", (t) => fieldsCases(t, boot));
