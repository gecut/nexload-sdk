import assert from "node:assert/strict";
import { test } from "node:test";

import { createTestRevalidator } from "../dist/testing.js";

test("createTestRevalidator works without url, records send(), and clears calls", async () => {
  const { revalidator, calls, clear } = createTestRevalidator();

  await revalidator.send({ tags: ["products"], paths: ["/shop"] });

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    tags: ["products"],
    paths: [{ path: "/shop" }],
  });

  clear();
  assert.equal(calls.length, 0);
});

test("flush of a test revalidator gives true after its batches were recorded", async () => {
  const { revalidator, calls } = createTestRevalidator();
  const req = { context: {}, payload: {} };

  revalidator.enqueue(req, { tags: ["products"] });

  assert.equal(await revalidator.flush(), true);
  assert.deepEqual(calls, [{ tags: ["products"], paths: [] }]);
});
