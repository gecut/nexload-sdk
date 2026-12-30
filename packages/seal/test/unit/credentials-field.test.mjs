import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { createOpener } from "../../dist/open/index.js";
import { mountCredentialsField } from "./admin-harness.mjs";
import { GARBAGE_PUBLIC_PEM, keyPair } from "./fixtures.mjs";

const PURPOSE = "nexload:sms";
const { publicKey, privateKey } = keyPair();
const jsonSchema = (schema) => z.toJSONSchema(schema, { io: "input" });
const props = {
  publicKey,
  purpose: PURPOSE,
  schemas: { kavenegar: jsonSchema(z.object({ apiKey: z.string().min(10) })), mock: jsonSchema(z.object({ token: z.string() })) },
  discriminatorField: "provider",
  flagField: "hasCredentials",
};
const mount = (overrides = {}) => mountCredentialsField({ ...props, ...overrides }, { fields: { provider: { value: "kavenegar" } } });
const isToken = (value) => typeof value === "string" && value.split(".").length === 5;

async function until(check, what) {
  for (let waited = 0; waited < 10_000; waited += 10) {
    if (check()) return;
    await delay(10);
  }
  assert.fail(`timed out: ${what}`);
}

test("the token of an older edit is dropped", async () => {
  const field = await mount();
  field.type("apiKey", "first-key-0123456789");
  field.type("apiKey", "second-key-0123456789");
  await until(() => isToken(field.form.value), "the token");
  await delay(100);
  const tokens = field.form.written.filter(isToken);
  assert.equal(tokens.length, 1);
  assert.deepEqual(await createOpener({ privateKeys: [privateKey], purpose: PURPOSE }).open(tokens[0]), { apiKey: "second-key-0123456789" });
});

test("a change of type during a seal drops the token", async () => {
  const field = await mount();
  field.type("apiKey", "first-key-0123456789");
  field.form.fields = { provider: { value: "mock" } };
  assert.equal(field.input("token").value, undefined);
  await delay(200);
  assert.equal(field.form.value, null);
  assert.deepEqual(field.form.written.filter(isToken), []);
});

test("until the token is ready the form holds the refused value", async () => {
  const field = await mount();
  field.type("apiKey", "first-key-0123456789");
  assert.equal(field.form.value, "invalid");
  await until(() => isToken(field.form.value), "the token");
});

test("a key that does not import shows its message", async () => {
  const field = await mount({ publicKey: GARBAGE_PUBLIC_PEM });
  field.type("apiKey", "first-key-0123456789");
  await until(() => field.errors().length > 0, "the message");
  assert.deepEqual(field.errors(), ["The seal public key is misconfigured on the server. Contact the developer."]);
  assert.equal(field.form.value, "invalid");
});

test("a hidden form forgets the typed values", async () => {
  const field = await mount();
  field.type("apiKey", "first-key-0123456789");
  assert.equal(field.input("apiKey").value, "first-key-0123456789");
  field.unmount();
  assert.equal(field.input("apiKey").value, undefined);
});

test("a form shown again starts without the input of before", async () => {
  const field = await mount();
  field.type("apiKey", "short");
  assert.equal(field.form.value, "invalid");
  field.unmount();
  field.show();
  assert.equal(field.form.value, null);
  assert.deepEqual(field.errors(), []);
});
