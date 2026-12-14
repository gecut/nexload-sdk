import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createSealer } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import {
  checkCredentialInputs,
  credentialInputs,
  credentialsState,
  groupIssues,
  hasStoredCredentials,
  INVALID_CREDENTIALS_INPUT,
  readInputValue,
  sealCredentialInputs,
} from "../../dist/payload/client/helpers.js";
import { keyPair } from "./fixtures.mjs";

const schema = z.toJSONSchema(
  z.object({ apiKey: z.string().min(10), retries: z.number().int().optional(), sandbox: z.boolean().optional(), region: z.enum(["ir", "eu"]).optional() }),
  { io: "input" },
);

test("credentialInputs maps JSON Schema types to input kinds, in order", () => {
  assert.deepEqual(credentialInputs(schema), [
    { name: "apiKey", required: true, kind: "secret" },
    { name: "retries", required: false, kind: "number" },
    { name: "sandbox", required: false, kind: "boolean" },
    { name: "region", required: false, kind: "enum", options: ["ir", "eu"] },
  ]);
});

test("readInputValue types the raw input", () => {
  assert.equal(readInputValue("boolean", true), true);
  assert.equal(readInputValue("secret", ""), undefined);
  assert.equal(readInputValue("secret", "  a "), "  a ");
  assert.equal(readInputValue("number", "12"), 12);
  assert.equal(readInputValue("number", "x1"), "x1");
});

test("checkCredentialInputs: empty, invalid with paths, valid with parsed data", () => {
  assert.deepEqual(checkCredentialInputs({}, schema), { status: "empty" });
  assert.deepEqual(checkCredentialInputs({ apiKey: undefined }, schema), { status: "empty" });
  const invalid = checkCredentialInputs({ apiKey: "short" }, schema);
  assert.equal(invalid.status, "invalid");
  assert.equal(invalid.issues[0].path, "apiKey");
  assert.deepEqual(checkCredentialInputs({ apiKey: "0123456789", unknown: "x" }, schema), { status: "valid", data: { apiKey: "0123456789" } });
});

test("sealCredentialInputs seals only valid input, and the token opens to the parsed data", async () => {
  const { publicKey, privateKey } = keyPair();
  const sealer = createSealer({ publicKey, purpose: "nexload:test" });
  assert.deepEqual(await sealCredentialInputs({}, schema, sealer), { status: "empty" });
  assert.equal((await sealCredentialInputs({ apiKey: "x" }, schema, sealer)).status, "invalid");
  const sealed = await sealCredentialInputs({ apiKey: "0123456789", sandbox: true }, schema, sealer);
  assert.equal(sealed.status, "sealed");
  const opener = createOpener({ privateKeys: [privateKey], purpose: "nexload:test" });
  assert.deepEqual(await opener.open(sealed.token), { apiKey: "0123456789", sandbox: true });
});

test("groupIssues splits by first path segment", () => {
  const { byName, other } = groupIssues([{ path: "apiKey", message: "a" }, { path: "", message: "b" }, { path: "zzz.y", message: "c" }], ["apiKey"]);
  assert.deepEqual(byName.get("apiKey"), [{ path: "apiKey", message: "a" }]);
  assert.deepEqual(other.map((issue) => issue.message), ["b", "c"]);
});

test("hasStoredCredentials reads the configured field names", () => {
  const names = { discriminatorField: "provider", flagField: "hasCredentials" };
  assert.equal(hasStoredCredentials({ provider: "kavenegar", hasCredentials: true }, names, "kavenegar"), true);
  assert.equal(hasStoredCredentials({ provider: "kavenegar", hasCredentials: true }, names, "other"), false);
  assert.equal(hasStoredCredentials({ provider: "kavenegar", hasCredentials: false }, names, "kavenegar"), false);
  assert.equal(hasStoredCredentials(undefined, names, "kavenegar"), false);
});

test("credentialsState and the invalid marker", () => {
  assert.equal(credentialsState({ hasCredentials: true, replacing: false }), "set");
  assert.equal(credentialsState({ hasCredentials: true, replacing: true }), "editing");
  assert.equal(credentialsState({ hasCredentials: false, replacing: false }), "editing");
  assert.equal(INVALID_CREDENTIALS_INPUT, "invalid");
});
