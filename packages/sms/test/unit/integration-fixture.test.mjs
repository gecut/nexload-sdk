import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "../integration/fixture.mjs";

test("the Postgres run of the integration suite fails without a database URL", async (t) => {
  t.after(() => delete process.env.NEXLOAD_TEST_DB);

  delete process.env.SMS_POSTGRES_URL;
  process.env.NEXLOAD_TEST_DB = "postgres";

  // Falling back to SQLite, or a skip, would report a run on Postgres that did not happen.
  await assert.rejects(setup(), { message: "SMS_POSTGRES_URL is not set" });
});
