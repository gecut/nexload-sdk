import assert from "node:assert/strict";
import test from "node:test";

import { mockSmsAdapter } from "../../dist/server/adapters/index.js";
import { createSmsServer } from "../../dist/server/index.js";

import { setup } from "./fixture.mjs";
import { templates } from "./templates.mjs";

// The hook of a host that waits for something inside each write. On SQLite with transactions, the write of another request
// that starts meanwhile fails as busy, and the connection stays locked.
const configure = (config) => ({
  ...config,
  collections: config.collections.map((collection) =>
    collection.slug === "sms-messages" ? { ...collection, hooks: { ...collection.hooks, afterChange: [() => new Promise((resolve) => setTimeout(resolve, 5))] } } : collection,
  ),
});
const h = await setup({ configure });

test.after(() => h.destroy());

test("a graceful stop gives every OTP back when a host hook is asynchronous", async () => {
  await h.provider();

  const ids = [];

  for (let i = 0; i < 8; i++) ids.push((await h.enqueue({ template: "otp", to: `0912000003${i}`, tokens: { token: "4821" } })).id);

  const mock = mockSmsAdapter();
  let worker;
  const send = async (ctx) => {
    void worker.stop();

    return mock.send(ctx);
  };

  worker = createSmsServer({ cms: h.client, sealPrivateKeys: [h.keys.privateKey], adapters: [{ ...mock, send }], templates, logger: h.logger }).worker();
  await worker.tick();
  await worker.stop();

  const rows = [];

  for (const id of ids) rows.push(await h.message(id));

  assert.deepEqual(rows.map((row) => row.status), ["sent", ...Array(7).fill("queued")]);
  assert.deepEqual(rows.slice(1).map((row) => row.tokens), Array(7).fill({ token: "4821" }));
  assert.equal(h.logs.some((entry) => entry.event === "sms.messages.release_failed"), false);
});
