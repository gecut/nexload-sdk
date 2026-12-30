import assert from "node:assert/strict";
import test from "node:test";

import { isSmsError } from "../../dist/index.js";

import { setup, smsCode } from "./fixture.mjs";

const h = await setup();

test.after(() => h.destroy());

test("no active provider: getActiveProvider is NO_ACTIVE_PROVIDER", async () => {
  await assert.rejects(h.client.sms.getActiveProvider({}), smsCode("NO_ACTIVE_PROVIDER"));
});

test("credentials are sealed and never readable through Payload", async () => {
  const created = await h.provider({ isActive: false, apiKey: "secret-key-123" });
  const read = await h.payload.findByID({ collection: "sms-providers", id: created.id, depth: 0 });
  const raw = await h.payload.db.find({ collection: "sms-providers", where: { id: { equals: created.id } }, pagination: false });

  assert.equal(read.hasCredentials, true);
  assert.equal(read.sealedCredentials, undefined);
  assert.equal(read.credentialsInput, undefined);
  assert.match(raw.docs[0].sealedCredentials, /^eyJ/);
  assert.doesNotMatch(raw.docs[0].sealedCredentials, /secret-key-123/);
});

test("activating a type some template does not map is PROVIDER_UNMAPPED", async () => {
  await assert.rejects(h.provider({ type: "other" }), (error) => {
    smsCode("PROVIDER_UNMAPPED")(error);

    const details = { type: "other", templates: ["otp", "timed", "notice"] };

    assert.deepEqual(error.data, { code: "PROVIDER_UNMAPPED", ...details });
    // A Local API caller finds the SmsError here.
    assert.ok(isSmsError(error.cause));
    assert.deepEqual(error.cause.details, details);

    return true;
  });

  const inactive = await h.provider({ type: "other", isActive: false });

  await assert.rejects(h.payload.update({ collection: "sms-providers", id: inactive.id, data: { isActive: true } }), smsCode("PROVIDER_UNMAPPED"));
});

test("exactly one provider is active: activating one deactivates the others", async () => {
  const a = await h.provider();
  const b = await h.provider();
  const active = await h.find("sms-providers", { isActive: { equals: true } });

  assert.deepEqual(active.map((doc) => doc.id), [b.id]);
  assert.equal((await h.payload.findByID({ collection: "sms-providers", id: a.id })).isActive, false);

  const provider = await h.client.sms.getActiveProvider({});

  assert.equal(provider.providerId, String(b.id));
  assert.equal(provider.providerType, "mock");
  assert.match(provider.sealedCredentials, /^eyJ/);
});
