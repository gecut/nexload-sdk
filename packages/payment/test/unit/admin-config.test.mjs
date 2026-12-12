import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { z } from "zod";

import { defineAdapterDescriptor, generateSealKeyPair, mockDescriptor } from "../../dist/index.js";
import {
  adminActionUrl,
  adminErrorMessage,
  buildRefundBody,
  credentialInputs,
  credentialsState,
  groupIssues,
  hasStoredCredentials,
  readErrorCode,
  readInputValue,
  readInvoiceItems,
  savedFilterHref,
  sealCredentialInputs,
} from "../../dist/payload/client/helpers.js";
import { paymentPlugin } from "../../dist/payload/index.js";
import { openCredentials } from "../../dist/server/index.js";

const CLIENT = "@nexload-sdk/payment/payload/client";
const keys = generateSealKeyPair();
const OVERDUE_MS = 3 * 24 * 60 * 60 * 1000;

const buildConfig = (methodTypes) =>
  paymentPlugin({
    sealPublicKey: { keyId: keys.keyId, publicKey: keys.publicKey },
    serviceToken: randomBytes(32).toString("base64url"),
    ownerCollection: "users",
    isAdmin: () => true,
    methodTypes,
    cardToCard: { enabled: true },
    overdueDeliveryMs: OVERDUE_MS,
  })({ collections: [{ slug: "users", auth: true, fields: [] }] });

const descriptor = (type, credentials) =>
  defineAdapterDescriptor({
    type,
    unit: "IRR",
    credentials,
    capabilities: {},
    timing: { verifyDeadlineMs: 60_000, reconcileAfterMs: 60_000 },
    requiresItems: false,
  });

const strict = descriptor(
  "strict",
  z.object({
    merchant: z.uuid(),
    secret: z.string().min(8),
    terminal: z.number().int().min(1),
    mode: z.enum(["a", "b"]),
    trace: z.boolean().optional(),
  }),
);
const config = await buildConfig([mockDescriptor, strict]);

const collection = (slug) => config.collections.find((candidate) => candidate.slug === slug);
const field = (slug, name) => collection(slug).fields.find((candidate) => candidate.name === name);

const credentialsProps = () => field("payment-methods", "credentialsInput").admin.components.Field.clientProps;
const sealKey = { keyId: keys.keyId, publicKey: keys.publicKey };

test("credentialsInput renders CredentialsField with the public key and each type's credentials JSON Schema", () => {
  const credentials = field("payment-methods", "credentialsInput");
  const props = credentialsProps();

  assert.equal(credentials.admin.components.Field.path, `${CLIENT}#CredentialsField`);
  assert.deepEqual(props.sealPublicKey, sealKey);
  assert.deepEqual(props.methodTypes.mock, z.toJSONSchema(mockDescriptor.credentials, { io: "input" }));
  assert.deepEqual(props.methodTypes.strict, z.toJSONSchema(strict.credentials, { io: "input" }));

  const sealed = sealCredentialInputs({ merchant: "m" }, props.methodTypes.mock, sealKey).blob;

  assert.equal(credentials.validate(sealed), true);
  assert.equal(credentials.validate(null), true);
  assert.equal(credentials.validate({ merchant: "local-api" }), true);
  assert.equal(typeof credentials.validate("invalid"), "string");
  // The private key never reaches the admin config.
  assert.equal(JSON.stringify(config).includes(keys.privateKey), false);
});

test("review, refund and retry actions are mounted on their collections", () => {
  assert.equal(field("payment-attempts", "reviewActions").admin.components.Field, `${CLIENT}#CardReviewActions`);
  assert.equal(field("payment-invoices", "refundAction").admin.components.Field, `${CLIENT}#RefundAction`);
  assert.equal(field("payment-tasks", "retryAction").admin.components.Field, `${CLIENT}#TaskRetryAction`);

  for (const [slug, name] of [["payment-attempts", "reviewActions"], ["payment-invoices", "refundAction"], ["payment-tasks", "retryAction"]]) {
    assert.equal(field(slug, name).type, "ui");
  }
});

test("action conditions show each action only where the endpoint accepts it", () => {
  const review = field("payment-attempts", "reviewActions").admin.condition;
  const refund = field("payment-invoices", "refundAction").admin.condition;
  const retry = field("payment-tasks", "retryAction").admin.condition;

  assert.equal(review({ status: "awaiting-review", methodSnapshot: { type: "card-to-card" } }), true);
  assert.equal(review({ status: "awaiting-review", methodSnapshot: { type: "mock" } }), false);
  assert.equal(review({ status: "paid", methodSnapshot: { type: "card-to-card" } }), false);
  assert.equal(refund({ status: "paid" }), true);
  assert.equal(refund({ status: "partially-refunded" }), true);
  assert.equal(refund({ status: "open" }), false);
  assert.equal(retry({ status: "failed" }), true);
  assert.equal(retry({ status: "queued" }), false);
});

test("saved list filters: awaiting review on attempts, delivery overdue on invoices", () => {
  const [attempts] = collection("payment-attempts").admin.components.beforeListTable;
  const [invoices] = collection("payment-invoices").admin.components.beforeListTable;

  assert.equal(attempts.path, `${CLIENT}#SavedFilters`);
  assert.deepEqual(attempts.clientProps, { filters: [{ label: "Awaiting review", kind: "awaiting-review" }] });
  assert.equal(invoices.path, `${CLIENT}#SavedFilters`);
  assert.deepEqual(invoices.clientProps, { filters: [{ label: "Delivery overdue", kind: "delivery-overdue", overdueDeliveryMs: OVERDUE_MS }] });
});

test("savedFilterHref builds the list where clause", () => {
  const now = Date.parse("2026-12-13T00:00:00.000Z");
  const awaiting = new URLSearchParams(savedFilterHref({ label: "Awaiting review", kind: "awaiting-review" }, now).slice(1));
  const overdue = new URLSearchParams(savedFilterHref({ label: "Delivery overdue", kind: "delivery-overdue", overdueDeliveryMs: OVERDUE_MS }, now).slice(1));

  assert.equal(awaiting.get("where[status][equals]"), "awaiting-review");
  assert.equal(overdue.get("where[and][0][delivery.status][equals]"), "pending");
  assert.equal(overdue.get("where[and][1][paidAt][less_than]"), new Date(now - OVERDUE_MS).toISOString());
});

test("payload/client bundle keeps 'use client' and imports no payload server code", async () => {
  const bundle = await readFile(new URL("../../dist/payload/client/index.js", import.meta.url), "utf8");
  const imports = [...bundle.matchAll(/^import\s.*?from\s+["']([^"']+)["']/gm)].map((match) => match[1]);

  assert.match(bundle.split("\n").slice(0, 3).join("\n"), /^"use client";$/m);
  assert.deepEqual(
    imports.filter((specifier) => specifier === "payload" || specifier.startsWith("payload/") || specifier.includes("/server") || specifier.startsWith("@payloadcms/db")),
    [],
  );
  assert.equal(bundle.includes("openCredentials"), false);

  for (const name of ["CredentialsField", "CardReviewActions", "RefundAction", "TaskRetryAction", "SavedFilters"]) {
    assert.match(bundle, new RegExp(`export\\s*\\{[^}]*\\b${name}\\b`, "s"));
  }
});

test("config build throws, naming the method type, on a credentials schema JSON Schema cannot represent", () => {
  assert.throws(() => buildConfig([descriptor("dated", z.object({ since: z.date() }))]), (error) => {
    assert.equal(error instanceof TypeError, true);
    assert.match(error.message, /"dated"/);

    return true;
  });
});

test("credentialInputs types each input from the JSON Schema", () => {
  assert.deepEqual(credentialInputs(credentialsProps().methodTypes.strict), [
    { name: "merchant", required: true, kind: "secret" },
    { name: "secret", required: true, kind: "secret" },
    { name: "terminal", required: true, kind: "number" },
    { name: "mode", required: true, kind: "enum", options: ["a", "b"] },
    { name: "trace", required: false, kind: "boolean" },
  ]);
});

test("readInputValue: only an empty string is blank, text is kept as typed, numbers are numbers", () => {
  assert.equal(readInputValue("secret", ""), undefined);
  assert.equal(readInputValue("secret", "  padded  "), "  padded  ");
  assert.equal(readInputValue("number", "42"), 42);
  assert.equal(readInputValue("number", "4x"), "4x");
  assert.equal(readInputValue("number", ""), undefined);
  assert.equal(readInputValue("boolean", true), true);
  assert.equal(readInputValue("boolean", false), false);
  assert.equal(readInputValue("enum", "a"), "a");
});

const UUID = "123e4567-e89b-12d3-a456-426614174000";
const VALID = { merchant: UUID, secret: "  spaced secret  ", terminal: 7, mode: "b" };

test("sealCredentialInputs: a value failing a format or length rule gives issue paths and no blob", () => {
  const schema = credentialsProps().methodTypes.strict;

  assert.deepEqual(sealCredentialInputs({}, schema, sealKey), { status: "empty" });

  const failed = sealCredentialInputs({ ...VALID, merchant: "not-a-uuid", secret: "short" }, schema, sealKey);

  assert.equal(failed.status, "invalid");
  assert.equal("blob" in failed, false);
  assert.deepEqual([...new Set(failed.issues.map((issue) => issue.path))].sort(), ["merchant", "secret"]);

  const missing = sealCredentialInputs({ secret: "long enough" }, schema, sealKey);

  assert.deepEqual([...new Set(missing.issues.map((issue) => issue.path))].sort(), ["merchant", "mode", "terminal"]);
});

test("sealCredentialInputs: a passing value seals exactly the parsed object, untrimmed", () => {
  const schema = credentialsProps().methodTypes.strict;
  const sealed = sealCredentialInputs({ ...VALID, trace: false, extra: "dropped" }, schema, sealKey);

  assert.equal(sealed.status, "sealed");
  assert.equal(sealed.blob.includes("spaced"), false);
  assert.deepEqual(openCredentials(sealed.blob, [keys]), { ...VALID, trace: false });
});

test("sealCredentialInputs: a number field must be a number within its bounds", () => {
  const schema = credentialsProps().methodTypes.strict;

  for (const terminal of [readInputValue("number", "4x"), 0, 1.5]) {
    const result = sealCredentialInputs({ ...VALID, terminal }, schema, sealKey);

    assert.equal(result.status, "invalid");
    assert.deepEqual(result.issues.map((issue) => issue.path), ["terminal"]);
  }

  assert.equal(openCredentials(sealCredentialInputs({ ...VALID, terminal: readInputValue("number", "12") }, schema, sealKey).blob, [keys]).terminal, 12);
});

test("credentialsState: set, replacing, or new", () => {
  assert.equal(credentialsState({ hasCredentials: true, replacing: false }), "set");
  assert.equal(credentialsState({ hasCredentials: true, replacing: true }), "editing");
  assert.equal(credentialsState({ hasCredentials: false, replacing: false }), "editing");
});

test("groupIssues puts each issue next to its input", () => {
  const issues = [{ path: "merchant", message: "a" }, { path: "terminal", message: "b" }, { path: "merchant", message: "c" }, { path: "", message: "d" }];
  const { byName, other } = groupIssues(issues, ["merchant", "terminal"]);

  assert.deepEqual(byName.get("merchant"), [issues[0], issues[2]]);
  assert.deepEqual(byName.get("terminal"), [issues[1]]);
  assert.deepEqual(other, [issues[3]]);
});

test("hasStoredCredentials follows the saved document, also after a save that changed the type", () => {
  assert.equal(hasStoredCredentials({ type: "mock", hasCredentials: true }, "mock"), true);
  // Saved with a new type and fresh credentials: set at once.
  assert.equal(hasStoredCredentials({ type: "strict", hasCredentials: true }, "strict"), true);
  // Type changed in the form but not saved yet: the stored credentials belong to the old type.
  assert.equal(hasStoredCredentials({ type: "mock", hasCredentials: true }, "strict"), false);
  assert.equal(hasStoredCredentials({ type: "mock", hasCredentials: false }, "mock"), false);
  assert.equal(hasStoredCredentials(undefined, "mock"), false);
});

test("adminErrorMessage maps endpoint codes to readable messages", () => {
  assert.match(adminErrorMessage("REFUND_EXCEEDS_PAID"), /more than/i);
  assert.match(adminErrorMessage("REFUND_NOT_SUPPORTED"), /provider/i);
  assert.match(adminErrorMessage("ITEMS_SUM_MISMATCH"), /items/i);
  assert.match(adminErrorMessage("INVALID_TRANSITION"), /no longer/i);
  assert.match(adminErrorMessage("FORBIDDEN"), /admin/i);
  assert.match(adminErrorMessage("SOMETHING_NEW"), /SOMETHING_NEW/);
  assert.match(adminErrorMessage(undefined), /unexpected/i);
  assert.match(adminErrorMessage("SESSION_EXPIRED"), /log in again/i);
});

test("readErrorCode: 401 is an expired session, otherwise the body's code", () => {
  assert.equal(readErrorCode(401, { errors: [{ message: "Unauthorized" }] }), "SESSION_EXPIRED");
  assert.equal(readErrorCode(409, { code: "REFUND_EXCEEDS_PAID" }), "REFUND_EXCEEDS_PAID");
  assert.equal(readErrorCode(500, undefined), undefined);
});

test("adminActionUrl joins serverURL, api route, collection, id and action", () => {
  assert.equal(adminActionUrl({ serverURL: "", api: "/api" }, "payment-attempts", 7, "approve"), "/api/payment-attempts/7/approve");
  assert.equal(adminActionUrl({ serverURL: "https://cms.example.com/", api: "/api" }, "payment-tasks", "a b", "retry"), "https://cms.example.com/api/payment-tasks/a%20b/retry");
});

test("buildRefundBody validates the admin's refund form", () => {
  const valid = { amount: "15000", unit: "IRT", reason: " damaged ", mode: "manual", items: {} };

  assert.deepEqual(buildRefundBody(valid), { body: { baseAmount: { amount: 15_000, unit: "IRT" }, reason: "damaged", mode: "manual" } });
  assert.deepEqual(buildRefundBody({ ...valid, amount: "0" }), { error: "INVALID_AMOUNT" });
  assert.deepEqual(buildRefundBody({ ...valid, amount: "1.5" }), { error: "INVALID_AMOUNT" });
  assert.deepEqual(buildRefundBody({ ...valid, reason: "  " }), { error: "INVALID_REASON" });
  assert.deepEqual(buildRefundBody({ ...valid, mode: "provider", items: { a: "2", b: "0", c: "" } }), {
    body: { baseAmount: { amount: 15_000, unit: "IRT" }, reason: "damaged", mode: "provider", items: [{ id: "a", quantity: 2 }] },
  });
  assert.deepEqual(buildRefundBody({ ...valid, items: { a: "-1" } }), { error: "INVALID_ITEMS" });
});

test("readInvoiceItems reads invoice lines from Payload form state", () => {
  const fields = {
    items: { value: 2 },
    "items.0.itemId": { value: "a" },
    "items.0.title": { value: "Book" },
    "items.0.quantity": { value: 3 },
    "items.1.itemId": { value: "b" },
    "items.1.title": { value: "Pen" },
    "items.1.quantity": { value: 1 },
  };

  assert.deepEqual(readInvoiceItems(fields), [
    { id: "a", title: "Book", quantity: 3 },
    { id: "b", title: "Pen", quantity: 1 },
  ]);
  assert.deepEqual(readInvoiceItems({}), []);
});
