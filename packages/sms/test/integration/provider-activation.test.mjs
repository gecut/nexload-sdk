import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { z } from "zod";

import { defineSmsAdapterDescriptor, defineSmsTemplates, isSmsError, mockSmsDescriptor } from "../../dist/index.js";

import { setup } from "./fixture.mjs";
import { otherDescriptor } from "./templates.mjs";

const MISSING = "برای فعال‌کردن این سرویس پیامک، اطلاعات اتصال آن را وارد کنید.";
const ONE_AT_A_TIME = "در هر بار فقط یک سرویس پیامک را می‌توان فعال کرد.";
const PROVIDERS = "sms-providers";

const backupDescriptor = defineSmsAdapterDescriptor({ type: "backup", credentials: z.object({ apiKey: z.string().min(8) }), mapping: z.object({ id: z.string().min(1) }) });
const providerTypes = [mockSmsDescriptor, backupDescriptor, otherDescriptor];
// `other` stays unmapped.
const mapped = (name) => ({ mock: { template: name }, backup: { id: name } });
const templates = defineSmsTemplates(providerTypes, {
  otp: { tokens: ["token"], sensitive: true, providers: mapped("otp") },
  timed: { tokens: ["token"], ttlMs: 120_000, providers: mapped("timed") },
  notice: { tokens: ["token"], providers: mapped("notice") },
});

const payloadLog = createTestLogger({ level: "debug" });
const h = await setup({ pluginOptions: { providerTypes, templates }, configure: (config) => ({ ...config, logger: payloadLog.logger }) });

test.after(() => h.destroy());

const activeIn = async (boot) => (await boot.find(PROVIDERS, { isActive: { equals: true } })).map((doc) => doc.id);
const active = () => activeIn(h);
const sealedToken = async () => (await h.client.sms.getActiveProvider({})).sealedCredentials;
const update = (id, data) => h.payload.update({ collection: PROVIDERS, id, data, depth: 0 });
const inactive = (title, type = "mock") => h.payload.create({ collection: PROVIDERS, data: { type, title, isActive: false }, depth: 0 });

/** Matches the refusal of a write that would activate a provider without credentials. */
const missing = (type = "mock") => (error) => {
  assert.equal(error.status, 422);
  assert.equal(error.message, MISSING);
  assert.deepEqual(error.data, { code: "INVALID_CREDENTIALS", type, reason: "missing" });
  assert.ok(isSmsError(error.cause));
  assert.deepEqual([error.cause.code, error.cause.details], ["INVALID_CREDENTIALS", { type, reason: "missing" }]);

  return true;
};

test("a new active provider needs credentials", async () => {
  const A = await h.provider();

  for (const credentials of [{}, { credentialsInput: null }, { credentialsInput: "" }]) {
    await assert.rejects(h.payload.create({ collection: PROVIDERS, data: { type: "mock", title: "Second", isActive: true, ...credentials } }), missing());
  }

  assert.deepEqual(await active(), [A.id]);
});

test("activating a provider without credentials is refused", async () => {
  const A = await h.provider();
  const B = await inactive("Second");

  await assert.rejects(update(B.id, { isActive: true }), missing());
  assert.deepEqual(await active(), [A.id]);

  await update(B.id, { isActive: true, credentialsInput: { apiKey: "second-secret-key" } });
  assert.deepEqual(await active(), [B.id]);
});

test("a new type for the active provider needs new credentials", async () => {
  const A = await h.provider();
  const before = await sealedToken();

  await assert.rejects(update(A.id, { type: "backup" }), missing("backup"));
  assert.deepEqual(await active(), [A.id]);
  assert.equal(await sealedToken(), before);

  await update(A.id, { type: "backup", credentialsInput: { apiKey: "backup-secret-key" } });
  assert.deepEqual(await active(), [A.id]);
  assert.notEqual(await sealedToken(), before);
});

test("an inactive provider may change its type and lose its credentials", async () => {
  const A = await h.provider();
  const B = await h.provider({ isActive: false });
  const changed = await update(B.id, { type: "backup" });

  assert.equal(changed.hasCredentials, false);
  await assert.rejects(update(B.id, { isActive: true }), missing("backup"));
  assert.deepEqual(await active(), [A.id]);
});

test("the active provider can be edited without credentials", async () => {
  const A = await h.provider();
  const before = await sealedToken();
  // The panel sends the whole form, with the credentials input empty.
  const body = { type: "mock", title: "Renamed", sender: "10001", isActive: true, credentialsInput: null };
  const response = await h.rest("PATCH", `/${PROVIDERS}/${A.id}`, { user: h.admin, body });

  assert.equal(response.status, 200);
  assert.deepEqual([response.body.doc.title, response.body.doc.sender, response.body.doc.isActive], ["Renamed", "10001", true]);
  assert.deepEqual(await active(), [A.id]);
  assert.equal(await sealedToken(), before);
});

test("a bulk activation leaves a provider with credentials active", async () => {
  const A = await h.provider();
  const B = await inactive("Second");
  const result = await h.payload.update({ collection: PROVIDERS, where: { id: { in: [A.id, B.id] } }, data: { isActive: true }, depth: 0 });

  assert.deepEqual(result.docs.map((doc) => doc.id), [A.id]);
  assert.deepEqual(result.errors, [{ id: B.id, isPublic: true, message: MISSING }]);
  assert.deepEqual(await active(), [A.id]);
});

test("one call activates at most one provider", async (t) => {
  const A = await h.provider();
  const B = await h.provider({ isActive: false });
  const C = await h.provider({ isActive: false });
  const activate = (docs, options = {}) =>
    h.payload.update({ collection: PROVIDERS, where: { id: { in: docs.map((doc) => doc.id) } }, data: { isActive: true }, depth: 0, ...options });
  const refused = (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.message, ONE_AT_A_TIME);
    assert.deepEqual(error.data, { code: "INVALID_TRANSITION", reason: "one-active-provider" });
    assert.ok(isSmsError(error.cause));

    return true;
  };

  await t.test("two inactive providers with credentials", async () => {
    await assert.rejects(activate([B, C]), refused);
    assert.deepEqual(await active(), [A.id]);
  });

  await t.test("the active provider and another one", async () => {
    await assert.rejects(activate([A, B]), refused);
    assert.deepEqual(await active(), [A.id]);
  });

  await t.test("credentials for all of them in the same call", async () => {
    const [D, E] = [await inactive("Fourth"), await inactive("Fifth")];
    const data = { isActive: true, credentialsInput: { apiKey: "shared-secret-key" } };

    await assert.rejects(activate([D, E], { data }), refused);
    assert.deepEqual(await active(), [A.id]);
  });

  await t.test("over REST", async () => {
    // The values that Payload's checkbox takes for true.
    for (const isActive of [true, "true"]) {
      const { status, body } = await h.rest("PATCH", `/${PROVIDERS}?where[id][in]=${B.id},${C.id}`, { user: h.admin, body: { isActive } });

      assert.equal(status, 409);
      assert.equal(body.errors[0].message, ONE_AT_A_TIME);
      assert.deepEqual(await active(), [A.id]);
    }

    const { status } = await h.rest("PATCH", `/${PROVIDERS}?where[id][in]=${B.id},${C.id}`, { user: h.customer, body: { isActive: true } });

    assert.equal(status, 403);
  });

  await t.test("a call that reaches one provider switches to it", async () => {
    await activate([B]);
    assert.deepEqual(await active(), [B.id]);

    await activate([A, C], { limit: 1, sort: "-id" });
    assert.deepEqual(await active(), [C.id]);
  });

  await t.test("other bulk writes are free", async () => {
    await activate([A, B, C], { data: { sender: "10001" } });
    assert.deepEqual(await active(), [C.id]);

    await activate([A, B, C], { data: { isActive: false } });
    assert.deepEqual(await active(), []);
  });
});

test("an activation switches the others off, whatever `select` leaves out", async () => {
  await h.provider();

  for (const select of ["select[title]=true", "select[isActive]=false"]) {
    const B = await h.provider({ isActive: false });
    const { status } = await h.rest("PATCH", `/${PROVIDERS}/${B.id}?${select}`, { user: h.admin, body: { isActive: true } });

    assert.equal(status, 200);
    assert.deepEqual(await active(), [B.id], select);
  }

  const body = { type: "mock", title: "Created", isActive: true, credentialsInput: { apiKey: "created-secret-key" } };
  const { body: created } = await h.rest("POST", `/${PROVIDERS}?select[title]=true`, { user: h.admin, body });

  assert.deepEqual(await active(), [created.doc.id], "create");
});

test("the panel's bulk edit does not offer the active flag", () => {
  const field = h.payload.collections[PROVIDERS].config.fields.find((entry) => entry.name === "isActive");

  assert.equal(field.admin.disableBulkEdit, true);
});

test("the panel offers no copy", async () => {
  const A = await h.provider();

  assert.equal(h.payload.collections[PROVIDERS].config.disableDuplicate, true);
  await assert.rejects(h.payload.duplicate({ collection: PROVIDERS, id: A.id }), /cannot be duplicated/);
  assert.deepEqual(await active(), [A.id]);
});

test("a copy never takes over", async (t) => {
  // A host may switch copying on again, so the guard and the field hook must hold without `disableDuplicate`.
  const configure = (config) => ({ ...config, collections: config.collections.map((entry) => (entry.slug === PROVIDERS ? { ...entry, disableDuplicate: false } : entry)) });
  const copying = await setup({ configure });

  t.after(() => copying.destroy());

  const A = await copying.provider();
  const duplicate = (body) => copying.rest("POST", `/${PROVIDERS}/${A.id}/duplicate`, { user: copying.admin, body });

  await t.test("a copy of the active provider is inactive", async () => {
    const { status, body } = await duplicate({});

    assert.equal(status, 200);
    assert.notEqual(body.doc.id, A.id);
    assert.deepEqual([body.doc.isActive, body.doc.hasCredentials], [false, false]);
    assert.deepEqual(await activeIn(copying), [A.id]);
  });

  await t.test("a copy that asks to be active is refused", async () => {
    const { status, body } = await duplicate({ isActive: true });

    assert.equal(status, 422);
    assert.equal(body.errors[0].message, MISSING);
    assert.deepEqual(await activeIn(copying), [A.id]);
  });
});

test("an admin sees why", async (t) => {
  const A = await h.provider();
  const start = payloadLog.entries.length;

  await t.test("without credentials", async () => {
    const { status, body } = await h.rest("POST", `/${PROVIDERS}`, { user: h.admin, body: { type: "mock", title: "Second", isActive: true } });

    assert.equal(status, 422);
    assert.equal(body.errors[0].message, MISSING);
    assert.equal(body.errors[0].data.code, "INVALID_CREDENTIALS");
  });

  await t.test("with a type that some template does not map", async () => {
    const B = await inactive("Second", "other");
    const { status, body } = await h.rest("PATCH", `/${PROVIDERS}/${B.id}`, { user: h.admin, body: { isActive: true } });

    assert.equal(status, 409);
    for (const name of ["otp", "timed", "notice"]) assert.ok(body.errors[0].message.includes(name), name);
    assert.deepEqual(body.errors[0].data, { code: "PROVIDER_UNMAPPED", type: "other", templates: ["otp", "timed", "notice"] });
  });

  await t.test("with credentials but no type", async () => {
    const { status, body } = await h.rest("POST", `/${PROVIDERS}`, { user: h.admin, body: { title: "Second", credentialsInput: { apiKey: "typed" } } });

    assert.equal(status, 422);
    assert.match(body.errors[0].message, /\(type\)$/);
    assert.deepEqual(body.errors[0].data, { code: "INVALID_CREDENTIALS", reason: "unknown-discriminator" });
    assert.doesNotMatch(JSON.stringify(body), /typed/);
  });

  await t.test("with credentials that do not fit the schema", async () => {
    const { status, body } = await h.rest("POST", `/${PROVIDERS}`, { user: h.admin, body: { type: "backup", title: "Second", isActive: true, credentialsInput: { apiKey: "typed" } } });

    assert.equal(status, 422);
    assert.match(body.errors[0].message, /apiKey/);
    assert.equal(body.errors[0].data.code, "INVALID_CREDENTIALS");
    assert.doesNotMatch(JSON.stringify(body), /typed/);
  });

  assert.deepEqual(await active(), [A.id]);

  assert.deepEqual(h.logs.filter((entry) => entry.level === "error"), []);

  // Payload logs a refusal itself.
  assert.ok(payloadLog.entries.length > start);
  assert.doesNotMatch(JSON.stringify([...payloadLog.entries.slice(start), ...h.logs]), /typed/);
});
