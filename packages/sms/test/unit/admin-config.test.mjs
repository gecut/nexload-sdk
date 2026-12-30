import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import test from "node:test";

import { defineSmsTemplates, kavenegarDescriptor, mockSmsDescriptor } from "../../dist/index.js";
import { adminActionUrl, adminErrorMessage, readErrorCode, savedFilterHref } from "../../dist/payload/client/helpers.js";
import { smsPlugin } from "../../dist/payload/index.js";

const CLIENT = "@nexload-sdk/sms/payload/client";
const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const templates = defineSmsTemplates([mockSmsDescriptor, kavenegarDescriptor], { otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" }, kavenegar: { pattern: "otp" } } } });
const config = await smsPlugin({ sealPublicKey: keys.publicKey, serviceToken: randomBytes(32).toString("base64url"), isAdmin: () => true, providerTypes: [mockSmsDescriptor, kavenegarDescriptor], templates })({ collections: [{ slug: "users", auth: true, fields: [] }] });
const collection = (slug) => config.collections.find((c) => c.slug === slug);
const field = (slug, name) => collection(slug).fields.find((f) => f.name === name);

test("providers: type options and the sms client entry for sealed credentials", () => {
  assert.deepEqual(field("sms-providers", "type").options, ["mock", "kavenegar"]);
  const credentials = field("sms-providers", "credentialsInput").admin.components.Field;

  assert.equal(credentials.path, `${CLIENT}#SealedCredentialsField`);
  assert.equal(credentials.clientProps.publicKey, keys.publicKey);
  assert.equal(credentials.clientProps.purpose, "nexload:sms");
  assert.equal(credentials.clientProps.discriminatorField, "type");
});

test("messages: tokens hidden for sensitive rows, retry action, saved filters, retry endpoint", () => {
  const tokens = field("sms-messages", "tokens");

  assert.equal(tokens.access.read({ doc: { sensitive: true } }), false);
  assert.equal(tokens.access.read({ doc: { sensitive: false } }), true);

  const retry = field("sms-messages", "retryAction");

  assert.equal(retry.admin.components.Field, `${CLIENT}#MessageRetryAction`);
  assert.equal(retry.admin.condition({ status: "failed" }), true);
  assert.equal(retry.admin.condition({ status: "failed", sensitive: true }), false);
  assert.equal(retry.admin.condition({ status: "sent" }), false);
  assert.equal(collection("sms-messages").admin.components.beforeListTable[0].path, `${CLIENT}#SavedFilters`);
  assert.ok(collection("sms-messages").endpoints.some((e) => e.method === "post" && e.path === "/:id/retry"));
});

test("messages: no document locks, because nobody edits a message in the panel", () => {
  assert.equal(collection("sms-messages").lockDocuments, false);
});

test("client helpers", () => {
  assert.equal(adminActionUrl({ serverURL: "https://cms.test/", api: "/api" }, "sms-messages", 7, "retry"), "https://cms.test/api/sms-messages/7/retry");
  assert.equal(readErrorCode(401, {}), "SESSION_EXPIRED");
  assert.equal(readErrorCode(409, { code: "INVALID_TRANSITION" }), "INVALID_TRANSITION");
  assert.match(adminErrorMessage("MESSAGE_NOT_FOUND"), /no longer exists/);
  assert.match(adminErrorMessage("WHATEVER"), /WHATEVER/);
  assert.equal(savedFilterHref({ label: "Failed", kind: "status", status: "failed" }, 0), "?where%5Bstatus%5D%5Bequals%5D=failed");

  const now = new Date(2026, 11, 14, 15, 30).getTime();
  const startOfDay = new Date(2026, 11, 14).toISOString();

  assert.equal(savedFilterHref({ label: "Today", kind: "today" }, now), `?${new URLSearchParams({ "where[createdAt][greater_than_equal]": startOfDay })}`);
});
