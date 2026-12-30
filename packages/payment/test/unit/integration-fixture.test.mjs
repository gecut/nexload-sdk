import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createPaymentTestPayload } from "../integration/fixture.mjs";

test("the Postgres run of the integration suite fails without a database URL", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "payment-fixture-"));

  t.after(() => rm(dir, { recursive: true, force: true }));
  t.after(() => delete process.env.NEXLOAD_TEST_DB);

  delete process.env.PAYMENT_POSTGRES_URL;
  process.env.NEXLOAD_TEST_DB = "postgres";

  // Falling back to SQLite, or a skip, would report a run on Postgres that did not happen.
  await assert.rejects(createPaymentTestPayload({ dir }), { message: "PAYMENT_POSTGRES_URL is not set" });
});
