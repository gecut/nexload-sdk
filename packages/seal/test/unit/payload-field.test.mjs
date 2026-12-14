import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createSealer } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import { sealedCredentialsField } from "../../dist/payload/index.js";
import { keyPair } from "./fixtures.mjs";

const PURPOSE = "nexload:sms";
const SECRET = "kavenegar-secret-0123456789";
const { publicKey, privateKey } = keyPair();
const schemas = {
  kavenegar: z.object({ apiKey: z.string().min(10), sender: z.string().optional() }),
  mock: z.object({ token: z.string(), sandbox: z.boolean().optional() }),
};
const credentials = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas, discriminatorField: "provider" });
const { beforeChange, afterRead } = credentials.hooks;
const opener = createOpener({ privateKeys: [privateKey], purpose: PURPOSE });
const byName = (name) => credentials.fields.find((field) => field.name === name);

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("expected a rejection");
}

test("fields: names, types, access, component and client props", () => {
  assert.deepEqual(credentials.fields.map((field) => field.name), ["credentialsInput", "sealedCredentials", "hasCredentials"]);
  const input = byName("credentialsInput");
  assert.equal(input.type, "json");
  assert.equal(input.virtual, true);
  const component = input.admin.components.Field;
  assert.equal(component.path, "@nexload-sdk/seal/payload/client#SealedCredentialsField");
  assert.equal(component.clientProps.purpose, PURPOSE);
  assert.equal(component.clientProps.discriminatorField, "provider");
  assert.equal(component.clientProps.flagField, "hasCredentials");
  assert.ok(component.clientProps.publicKey.includes("BEGIN PUBLIC KEY"));
  assert.deepEqual(Object.keys(component.clientProps.schemas), ["kavenegar", "mock"]);
  assert.ok(component.clientProps.schemas.kavenegar.properties.apiKey);
  assert.ok(!JSON.stringify(credentials.fields).includes("PRIVATE KEY"));
  const wrapped = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas, clientComponent: "@acme/pkg/client#Field" });
  assert.equal(wrapped.fields[0].admin.components.Field.path, "@acme/pkg/client#Field");
  const sealed = byName("sealedCredentials");
  assert.equal(sealed.access.read(), false);
  assert.equal(sealed.admin.hidden, true);
  assert.equal(input.admin.condition({ provider: "kavenegar" }), true);
  assert.equal(input.admin.condition({ provider: "card-to-card" }), false);
  assert.equal(byName("hasCredentials").admin.condition({ provider: "mock" }), true);
});

test("custom field names are used", () => {
  const custom = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas, inputField: "secretIn", sealedField: "secretBox", flagField: "hasSecret" });
  assert.deepEqual(custom.fields.map((field) => field.name), ["secretIn", "secretBox", "hasSecret"]);
});

test("bad options throw at config time", () => {
  assert.throws(() => sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas: {} }), TypeError);
  assert.throws(() => sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas: { d: z.object({ at: z.date() }) } }), TypeError);
  assert.throws(() => sealedCredentialsField({ publicKey: "nope", purpose: PURPOSE, schemas }), { code: "SEAL_KEY_INVALID" });
});

test("string input sealed in the browser is stored as is", async () => {
  const token = await createSealer({ publicKey, purpose: PURPOSE }).seal({ apiKey: SECRET });
  const data = await beforeChange({ data: { provider: "kavenegar", credentialsInput: token }, operation: "create" });
  assert.equal(data.sealedCredentials, token);
  assert.equal(data.hasCredentials, true);
  assert.ok(!("credentialsInput" in data));
});

test("string input that is not this key's and purpose's token is rejected without echoing it", async () => {
  const otherPurpose = await createSealer({ publicKey, purpose: "nexload:payment" }).seal({ apiKey: SECRET });
  for (const input of [SECRET, otherPurpose, "invalid"]) {
    const error = await rejection(beforeChange({ data: { provider: "kavenegar", credentialsInput: input }, operation: "create" }));
    assert.equal(error.status, 400);
    assert.equal(error.data.reason, "malformed-seal");
    assert.ok(!JSON.stringify({ message: error.message, data: error.data }).includes(SECRET));
  }
});

test("object input (Local API) is validated, stripped of unknown keys and sealed server-side", async () => {
  const data = await beforeChange({ data: { provider: "kavenegar", credentialsInput: { apiKey: SECRET, extra: "drop" } }, operation: "create" });
  assert.equal(data.hasCredentials, true);
  assert.deepEqual(await opener.open(data.sealedCredentials), { apiKey: SECRET });
});

test("invalid object input lists paths and codes only", async () => {
  const error = await rejection(beforeChange({ data: { provider: "kavenegar", credentialsInput: { apiKey: 12345 } }, operation: "create" }));
  assert.equal(error.status, 400);
  assert.equal(error.data.reason, "schema");
  assert.deepEqual(error.data.issues[0].path, ["apiKey"]);
  assert.equal(typeof error.data.issues[0].code, "string");
  assert.ok(!JSON.stringify(error.data).includes("12345"));
});

test("input for a discriminator without a schema is rejected", async () => {
  const error = await rejection(beforeChange({ data: { provider: "card-to-card", credentialsInput: { a: 1 } }, operation: "create" }));
  assert.equal(error.data.reason, "unknown-discriminator");
});

test("the discriminator falls back to the stored document on update", async () => {
  const data = await beforeChange({ data: { credentialsInput: { token: "t" } }, operation: "update", originalDoc: { provider: "mock" } });
  assert.deepEqual(await opener.open(data.sealedCredentials), { token: "t" });
});

test("client-sent sealed value and flag are always dropped", async () => {
  const data = await beforeChange({
    data: { provider: "kavenegar", sealedCredentials: "forged", hasCredentials: true },
    operation: "update",
    originalDoc: { provider: "kavenegar" },
  });
  assert.ok(!("sealedCredentials" in data));
  assert.ok(!("hasCredentials" in data));
});

test("discriminator change without input clears the stored value", async () => {
  const data = await beforeChange({ data: { provider: "mock" }, operation: "update", originalDoc: { provider: "kavenegar" } });
  assert.equal(data.sealedCredentials, null);
  assert.equal(data.hasCredentials, false);
});

test("create without input sets the flag false; empty input keeps stored credentials on update", async () => {
  const created = await beforeChange({ data: { provider: "mock", credentialsInput: "" }, operation: "create" });
  assert.equal(created.hasCredentials, false);
  assert.ok(!("sealedCredentials" in created));
  const updated = await beforeChange({ data: { provider: "mock", credentialsInput: null }, operation: "update", originalDoc: { provider: "mock" } });
  assert.ok(!("sealedCredentials" in updated));
  assert.ok(!("hasCredentials" in updated));
});

test("rejectInput replaces the default error", async () => {
  class MyError extends Error {}
  const custom = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas, discriminatorField: "provider", rejectInput: (r) => new MyError(r.reason) });
  const error = await rejection(custom.hooks.beforeChange({ data: { provider: "kavenegar", credentialsInput: "x" }, operation: "create" }));
  assert.ok(error instanceof MyError);
  assert.equal(error.message, "malformed-seal");
});

test("afterRead strips the sealed value and input, keeps the flag", () => {
  const doc = afterRead({ doc: { id: 1, provider: "mock", sealedCredentials: "token", credentialsInput: "x", hasCredentials: true } });
  assert.deepEqual(doc, { id: 1, provider: "mock", hasCredentials: true });
});

test("input field validation accepts tokens and blanks, refuses anything else", async () => {
  const validate = byName("credentialsInput").validate;
  const token = await createSealer({ publicKey, purpose: PURPOSE }).seal({ token: "t" });
  assert.equal(await validate(token, {}), true);
  assert.equal(await validate("", {}), true);
  assert.equal(await validate(undefined, {}), true);
  assert.equal(await validate({ token: "t" }, {}), true);
  assert.equal(typeof (await validate("invalid", {})), "string");
});
