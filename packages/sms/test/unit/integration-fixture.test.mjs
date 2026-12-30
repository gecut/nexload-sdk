import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { setup } from "../integration/fixture.mjs";

test("the Postgres run of the integration suite fails without a database URL, and leaves no folder behind", async (t) => {
  const { NEXLOAD_TEST_DB, SMS_POSTGRES_URL, TMPDIR } = process.env;
  const dir = await mkdtemp(path.join(tmpdir(), "sms-fixture-"));

  t.after(async () => {
    for (const [name, value] of Object.entries({ NEXLOAD_TEST_DB, SMS_POSTGRES_URL, TMPDIR })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(dir, { recursive: true, force: true });
  });

  delete process.env.SMS_POSTGRES_URL;
  process.env.NEXLOAD_TEST_DB = "postgres";
  // The fixture makes its folder in `tmpdir()`.
  process.env.TMPDIR = dir;

  // Falling back to SQLite, or a skip, would report a run on Postgres that did not happen.
  await assert.rejects(setup(), { message: "SMS_POSTGRES_URL is not set" });
  assert.deepEqual(await readdir(dir), []);
});
