import assert from "node:assert/strict";
import test from "node:test";

import { setup } from "./fixture.mjs";

// SQLite without transactions (one connection): concurrent claims interleave instead of failing SQLITE_BUSY.
const h = await setup({ transactions: false });

test.after(() => h.destroy());

test("two workers claiming at once never get the same message", async () => {
  await h.provider();

  const ids = [];

  for (let i = 0; i < 10; i++) ids.push((await h.enqueue({ template: "notice", to: "09121234567", tokens: { token: String(i) } })).id);

  const [a, b] = await Promise.all([h.claim(60_000, 10), h.claim(60_000, 10)]);
  const first = a.messages.map((m) => m.messageId);
  const second = b.messages.map((m) => m.messageId);

  assert.equal(first.filter((id) => second.includes(id)).length, 0);
  assert.deepEqual([...first, ...second].sort(), [...ids].sort());
});
