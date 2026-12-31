import assert from "node:assert/strict";
import test from "node:test";

import { APIError, buildConfig } from "payload";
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
const opener = createOpener({ privateKeys: [privateKey], purpose: PURPOSE });
const byName = (name) => credentials.fields.find((field) => field.name === name);

/** Runs the input field's `beforeChange` hook the way Payload does for a top-level field; returns the data. */
function runBeforeChange(field, { data, operation, originalDoc }) {
  const input = field.fields.find((candidate) => candidate.name === "credentialsInput");
  const siblingData = data;
  return Promise.all(
    input.hooks.beforeChange.map((hook) =>
      hook({ data, siblingData, operation, originalDoc, previousSiblingDoc: originalDoc ?? {}, value: siblingData.credentialsInput }),
    ),
  ).then(() => siblingData);
}
const beforeChange = (args) => runBeforeChange(credentials, args);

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
  // React refuses anything but plain data in the props of a client component, a hidden property too.
  for (const schema of Object.values(component.clientProps.schemas)) assert.deepEqual(Object.getOwnPropertyNames(schema), Object.keys(schema));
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
  const error = await rejection(runBeforeChange(custom, { data: { provider: "kavenegar", credentialsInput: "x" }, operation: "create" }));
  assert.ok(error instanceof MyError);
  assert.equal(error.message, "malformed-seal");
});

test("sealed field afterRead removes the token from the read document", () => {
  const [hook] = byName("sealedCredentials").hooks.afterRead;
  const doc = { id: 1, provider: "mock", sealedCredentials: "token", hasCredentials: true };
  assert.equal(hook({ value: "token", siblingData: doc, data: doc }), undefined);
  assert.deepEqual(doc, { id: 1, provider: "mock", hasCredentials: true });
});

test("the field no longer needs collection hooks", () => {
  assert.ok(!("hooks" in credentials));
  assert.ok(!("sealer" in credentials));
});

test("field hooks seal input without collection hooks", async () => {
  const field = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas });
  const siblingData = { type: "mock", credentialsInput: { token: "t" } };
  for (const hook of field.fields[0].hooks.beforeChange) {
    await hook({ data: siblingData, siblingData, operation: "create", previousSiblingDoc: {}, value: siblingData.credentialsInput });
  }
  assert.equal(siblingData.sealedCredentials.split(".").length, 5);
  assert.equal(siblingData.hasCredentials, true);
  assert.ok(!("credentialsInput" in siblingData));
  assert.deepEqual(await opener.open(siblingData.sealedCredentials), { token: "t" });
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

const input = { apiKey: SECRET };
const stored = { provider: "kavenegar", hasCredentials: true };
const bare = { provider: "kavenegar", hasCredentials: false };
const willHoldCases = [
  ["create without input", { data: { provider: "mock" }, operation: "create" }, false],
  ["a copy of a document with credentials", { data: { ...stored }, operation: "create", originalDoc: stored }, false],
  ["create with input", { data: { provider: "kavenegar", credentialsInput: input }, operation: "create" }, true],
  ["create with an empty string", { data: { provider: "kavenegar", credentialsInput: "" }, operation: "create" }, false],
  ["create with null", { data: { provider: "kavenegar", credentialsInput: null }, operation: "create" }, false],
  ["update of another field, with credentials", { data: { title: "x" }, operation: "update", originalDoc: stored }, true],
  ["update of another field, without credentials", { data: { title: "x" }, operation: "update", originalDoc: bare }, false],
  ["a forged flag", { data: { hasCredentials: true, sealedCredentials: "x" }, operation: "update", originalDoc: bare }, false],
  ["update with input", { data: { credentialsInput: input }, operation: "update", originalDoc: bare }, true],
  ["the same discriminator again", { data: { provider: "kavenegar" }, operation: "update", originalDoc: stored }, true],
  ["another discriminator", { data: { provider: "mock" }, operation: "update", originalDoc: stored }, false],
  ["another discriminator with input", { data: { provider: "mock", credentialsInput: { token: "t" } }, operation: "update", originalDoc: stored }, true],
];

for (const [name, change, expected] of willHoldCases) {
  test(`willHoldCredentials: ${name} gives ${expected}, as the field hook stores it`, async () => {
    const before = structuredClone(change.data);
    assert.equal(credentials.willHoldCredentials(change), expected);
    assert.deepEqual(change.data, before);
    const data = await beforeChange({ ...change, data: structuredClone(change.data) });
    assert.equal(data.hasCredentials ?? change.originalDoc?.hasCredentials, expected);
  });
}

test("willHoldCredentials without data or a stored document is false", () => {
  assert.equal(credentials.willHoldCredentials({ data: undefined, operation: "create" }), false);
  assert.equal(credentials.willHoldCredentials({ data: undefined, operation: "update" }), false);
});

test("willHoldCredentials reads the configured field names", () => {
  const custom = sealedCredentialsField({ publicKey, purpose: PURPOSE, schemas, discriminatorField: "kind", inputField: "secretIn", flagField: "hasSecret" });
  assert.equal(custom.willHoldCredentials({ data: { secretIn: input }, operation: "create" }), true);
  assert.equal(custom.willHoldCredentials({ data: { credentialsInput: input }, operation: "create" }), false);
  assert.equal(custom.willHoldCredentials({ data: {}, operation: "update", originalDoc: { kind: "mock", hasSecret: true } }), true);
  assert.equal(custom.willHoldCredentials({ data: {}, operation: "update", originalDoc: { kind: "mock", hasCredentials: true } }), false);
  assert.equal(custom.willHoldCredentials({ data: { kind: "kavenegar" }, operation: "update", originalDoc: { kind: "mock", hasSecret: true } }), false);
});

/** What Payload hands to a field hook: `versions` is normalized when the config is built. */
async function builtOwner(kind, versions) {
  const owner = { slug: "providers", ...(versions === undefined ? {} : { versions }), fields: [{ name: "provider", type: "text" }, ...credentials.fields] };
  const config = await buildConfig({
    secret: "test",
    db: { init: () => ({}), defaultIDType: "text" },
    typescript: { autoGenerate: false },
    [`${kind}s`]: [owner],
  });
  return { collection: null, global: null, [kind]: config[`${kind}s`].find(({ slug }) => slug === "providers") };
}

const saveIn = (owner, data, operation = "update") =>
  byName("credentialsInput").hooks.beforeChange[0]({ ...owner, data, siblingData: data, operation, previousSiblingDoc: { provider: "kavenegar" } });

test("a collection or global with drafts is refused on every write, with or without input", async () => {
  const owners = [
    await builtOwner("collection", { drafts: true }),
    await builtOwner("collection", { drafts: { autosave: true } }),
    await builtOwner("global", { drafts: true }),
  ];
  for (const owner of owners) {
    for (const operation of ["create", "update"]) {
      for (const input of [undefined, { apiKey: SECRET }]) {
        const error = await rejection(saveIn(owner, { provider: "kavenegar", credentialsInput: input }, operation));
        assert.ok(error instanceof APIError);
        assert.equal(error.status, 500);
        assert.equal(error.isPublic, true);
        assert.match(error.message, /versions\.drafts/u);
        assert.ok(!error.message.includes(SECRET));
      }
    }
  }
});

test("versions without drafts, and no versions, are accepted", async () => {
  for (const versions of [undefined, false, true, { drafts: false }, { maxPerDoc: 5 }]) {
    const data = { provider: "kavenegar", credentialsInput: { apiKey: SECRET } };
    await saveIn(await builtOwner("collection", versions), data);
    assert.equal(data.hasCredentials, true, JSON.stringify(versions));
  }
});
