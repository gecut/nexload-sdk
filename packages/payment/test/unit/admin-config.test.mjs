import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { z } from "zod";

import { createSealer } from "@nexload-sdk/seal";

import { defineAdapterDescriptor, mockDescriptor, PAYMENT_SEAL_PURPOSE, snapppayDescriptor, zibalDescriptor } from "../../dist/index.js";
import {
  adminActionUrl,
  adminErrorMessage,
  buildRefundBody,
  collectionActionUrl,
  connectionTestBody,
  connectionTestSubject,
  connectionTestView,
  newIdempotencyKey,
  readErrorCode,
  readErrorReason,
  readInvoiceItems,
  savedFilterHref,
} from "../../dist/payload/client/helpers.js";
import { paymentPlugin } from "../../dist/payload/index.js";
import { readClosure } from "../closure.mjs";

const CLIENT = "@nexload-sdk/payment/payload/client";
const keys = generateKeyPairSync("x25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const OVERDUE_MS = 3 * 24 * 60 * 60 * 1000;

const buildConfig = (methodTypes, options = {}) =>
  paymentPlugin({
    sealPublicKey: keys.publicKey,
    serviceToken: randomBytes(32).toString("base64url"),
    ownerCollection: "users",
    isAdmin: () => true,
    methodTypes,
    cardToCard: { enabled: true },
    overdueDeliveryMs: OVERDUE_MS,
    ...options,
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

test("credentialsInput renders the seal admin component with the public key and each type's credentials JSON Schema", async () => {
  const credentials = field("payment-methods", "credentialsInput");
  const props = credentialsProps();

  assert.equal(credentials.admin.components.Field.path, `${CLIENT}#SealedCredentialsField`);
  assert.equal(props.publicKey, keys.publicKey);
  assert.equal(props.purpose, PAYMENT_SEAL_PURPOSE);
  assert.equal(props.discriminatorField, "type");
  assert.equal(props.flagField, "hasCredentials");
  assert.deepEqual(Object.keys(props.schemas).sort(), ["mock", "strict"]);
  assert.deepEqual(props.schemas.mock, z.toJSONSchema(mockDescriptor.credentials, { io: "input" }));
  assert.deepEqual(props.schemas.strict, z.toJSONSchema(strict.credentials, { io: "input" }));

  const sealed = await createSealer({ publicKey: keys.publicKey, purpose: PAYMENT_SEAL_PURPOSE }).seal({ merchant: "m" });

  assert.equal(await credentials.validate(sealed), true);
  assert.equal(await credentials.validate(null), true);
  assert.equal(await credentials.validate({ merchant: "local-api" }), true);
  assert.equal(typeof (await credentials.validate("invalid")), "string");
  // The private key never reaches the admin config.
  assert.equal(JSON.stringify(config).includes(keys.privateKey), false);
});

test("credential fields keep their names and order, hide for card-to-card and follow the type", () => {
  const names = collection("payment-methods").fields.map((candidate) => candidate.name);

  assert.deepEqual(
    names.filter((name) => ["credentialsInput", "sealedCredentials", "hasCredentials"].includes(name)),
    ["credentialsInput", "sealedCredentials", "hasCredentials"],
  );
  assert.equal(names.indexOf("mode") + 1, names.indexOf("credentialsInput"));

  const { condition } = field("payment-methods", "credentialsInput").admin;

  assert.equal(condition({ type: "mock" }), true);
  assert.equal(condition({ type: "strict" }), true);
  assert.equal(condition({ type: "card-to-card" }), false);
  assert.equal(field("payment-methods", "hasCredentials").admin.condition({ type: "card-to-card" }), false);
  assert.equal(field("payment-methods", "credentialsInput").hooks.beforeChange.length, 1);
  assert.equal(field("payment-methods", "sealedCredentials").hooks.afterRead.length, 1);
  // The seal hooks sit on the fields. The collection has only the guard that keeps a method without credentials disabled.
  assert.equal((collection("payment-methods").hooks?.beforeChange ?? []).length, 1);
  assert.equal((collection("payment-methods").hooks?.afterRead ?? []).length, 0);
});

test("a card-to-card-only setup has no credential fields and no seal hooks", async () => {
  const cardOnly = await buildConfig([]);
  const methods = cardOnly.collections.find((candidate) => candidate.slug === "payment-methods");
  const names = methods.fields.map((candidate) => candidate.name);

  for (const name of ["credentialsInput", "sealedCredentials", "hasCredentials"]) assert.equal(names.includes(name), false);
  assert.equal((methods.hooks?.beforeChange ?? []).length, 0);
  assert.equal((methods.hooks?.afterRead ?? []).length, 0);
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
  const reached = readClosure(new URL("../../dist/payload/client/index.js", import.meta.url));
  const imports = [...reached.matchAll(/\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((match) => match[1]);

  assert.match(bundle.split("\n").slice(0, 3).join("\n"), /^"use client";$/m);
  assert.deepEqual(
    imports.filter((specifier) => specifier === "payload" || specifier.startsWith("payload/") || specifier.includes("/server") || specifier.startsWith("@payloadcms/db")),
    [],
  );
  assert.equal(reached.includes("openCredentials"), false);
  assert.equal(reached.includes("@nexload-sdk/seal/open"), false);

  for (const name of ["SealedCredentialsField", "CardReviewActions", "RefundAction", "TaskRetryAction", "ConnectionTestAction", "SavedFilters"]) {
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

test("adminErrorMessage maps endpoint codes to readable messages", () => {
  assert.match(adminErrorMessage("REFUND_EXCEEDS_PAID"), /more than/i);
  assert.match(adminErrorMessage("REFUND_NOT_SUPPORTED"), /provider/i);
  assert.match(adminErrorMessage("ITEMS_SUM_MISMATCH"), /items/i);
  assert.match(adminErrorMessage("INVALID_TRANSITION"), /no longer/i);
  assert.match(adminErrorMessage("FORBIDDEN"), /admin/i);
  assert.match(adminErrorMessage("SOMETHING_NEW"), /SOMETHING_NEW/);
  assert.match(adminErrorMessage(undefined), /unexpected/i);
  assert.match(adminErrorMessage("SESSION_EXPIRED"), /log in again/i);
  assert.match(adminErrorMessage("REFUND_IN_PROGRESS"), /another provider refund/i);
  assert.match(adminErrorMessage("IDEMPOTENCY_CONFLICT"), /already recorded/i);
  assert.match(adminErrorMessage("RELOAD_FAILED"), /reload/i);
  assert.equal(adminErrorMessage("REFUND_NOT_SUPPORTED", "repeated-item-ids"), adminErrorMessage("REFUND_NOT_SUPPORTED"));
  assert.match(adminErrorMessage("REFUND_NOT_SUPPORTED", "prior-manual-refund"), /[\u0600-\u06FF]/);
});

test("readErrorCode: 401 is an expired session, otherwise the body's code", () => {
  assert.equal(readErrorCode(401, { errors: [{ message: "Unauthorized" }] }), "SESSION_EXPIRED");
  assert.equal(readErrorCode(409, { code: "REFUND_EXCEEDS_PAID" }), "REFUND_EXCEEDS_PAID");
  assert.equal(readErrorCode(500, undefined), undefined);
  assert.equal(readErrorReason({ code: "REFUND_NOT_SUPPORTED", reason: "prior-manual-refund" }), "prior-manual-refund");
  for (const body of [undefined, null, "x", {}, { reason: 1 }]) assert.equal(readErrorReason(body), undefined);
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

test("buildRefundBody carries the key of the form", () => {
  const form = { amount: "15000", unit: "IRT", reason: "damaged", mode: "manual", items: {} };

  assert.equal(buildRefundBody(form, "key-1").body.idempotencyKey, "key-1");
  assert.equal("idempotencyKey" in buildRefundBody(form).body, false);
});

test("newIdempotencyKey is random and needs no secure context", (t) => {
  // `crypto.randomUUID` is missing on an admin panel that is served over plain HTTP.
  t.mock.method(globalThis.crypto, "randomUUID", () => {
    throw new Error("not in a secure context");
  });

  const keys = Array.from({ length: 20 }, newIdempotencyKey);

  for (const key of keys) assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(new Set(keys).size, keys.length);
});

test("the refund key is one hidden unique column", () => {
  const scope = field("payment-refunds", "idempotencyScope");

  assert.equal(scope.unique, true);
  assert.notEqual(scope.required, true);
  assert.equal(scope.admin.hidden, true);
  assert.equal(scope.admin.readOnly, true);
});

test("readInvoiceItems names no items when an id repeats, because a refund line names only the id", () => {
  const fields = { items: { value: 3 } };

  for (const [index, id] of ["a", "b", "a"].entries()) {
    fields[`items.${index}.itemId`] = { value: id };
    fields[`items.${index}.quantity`] = { value: 1 };
  }
  assert.deepEqual(readInvoiceItems(fields), []);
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

test("the connection test is there only when the host turned it on, and shows only for a type that can test", async () => {
  const methodsOf = async (types, options) => (await buildConfig(types, options)).collections.find((candidate) => candidate.slug === "payment-methods");
  const on = { connectionTest: { url: "http://api:3000/payment/connection-test" } };
  const names = (methods) => methods.fields.map((candidate) => candidate.name);
  const paths = (methods) => (methods.endpoints || []).map((endpoint) => `${endpoint.method} ${endpoint.path}`);
  const off = await methodsOf([zibalDescriptor]);
  const shown = await methodsOf([mockDescriptor, zibalDescriptor, snapppayDescriptor], on);
  const button = shown.fields.find((candidate) => candidate.name === "connectionTest");

  assert.equal(names(off).includes("connectionTest"), false);
  assert.deepEqual(paths(off), []);
  assert.deepEqual(paths(shown), ["post /test-connection"]);
  assert.equal(button.type, "ui");
  assert.equal(button.admin.components.Field, `${CLIENT}#ConnectionTestAction`);
  assert.equal(names(shown).indexOf("connectionTest"), names(shown).indexOf("hasCredentials") + 1);
  assert.deepEqual(["zibal", "snapppay", "mock", "card-to-card", undefined].map((type) => button.admin.condition({ type })), [true, true, false, false, false]);
  assert.equal(names(await methodsOf([mockDescriptor], on)).includes("connectionTest"), false);

  for (const url of ["/payment/test", "ftp://x.test", "", undefined]) await assert.rejects(async () => buildConfig([zibalDescriptor], { connectionTest: { url } }), TypeError);
});

test("connectionTestBody sends the token of the form, else the id of the saved method, else nothing", () => {
  const form = { id: 7, type: "zibal", mode: "live", credentialsInput: null, hasStored: true };

  assert.deepEqual(connectionTestBody(form), { type: "zibal", mode: "live", id: 7 });
  assert.deepEqual(connectionTestBody({ ...form, credentialsInput: "token" }), { type: "zibal", mode: "live", credentialsInput: "token" });
  assert.deepEqual(connectionTestBody({ ...form, id: undefined, hasStored: false, credentialsInput: "token" }), { type: "zibal", mode: "live", credentialsInput: "token" });
  // What the field holds while the typed values are not valid or not sealed yet.
  assert.equal(connectionTestBody({ ...form, credentialsInput: "invalid" }), undefined);
  assert.equal(connectionTestBody({ ...form, hasStored: false }), undefined);
  assert.equal(connectionTestBody({ ...form, id: undefined }), undefined);
});

test("a test result belongs to the values that were tested and to one saved state", () => {
  const stored = { type: "zibal", mode: "live", credentialsInput: null, savedAt: "2026-01-01T00:00:00.000Z" };
  const subject = connectionTestSubject(stored);

  assert.equal(connectionTestSubject({ ...stored, credentialsInput: undefined }), subject);
  for (const change of [{ type: "snapppay" }, { mode: "sandbox" }, { credentialsInput: "token" }]) assert.notEqual(connectionTestSubject({ ...stored, ...change }), subject);
  // Typed, saved, and the field is empty again: the stored credentials are other ones now.
  assert.notEqual(connectionTestSubject({ ...stored, savedAt: "2026-01-01T00:01:00.000Z" }), subject);
});

test("connectionTestView shows the message of the adapter, else one for the code, and never calls a failed call a refusal", () => {
  assert.equal(connectionTestView(200, { status: "ok" }).status, "ok");
  assert.deepEqual(connectionTestView(200, { status: "failed", code: "ZIBAL_RESULT_102", message: "پیام" }), { status: "failed", text: "پیام (ZIBAL_RESULT_102)" });
  assert.match(connectionTestView(200, { status: "failed", code: "SEAL_KEY_UNKNOWN" }).text, /کلید/);
  assert.match(connectionTestView(200, { status: "unknown", code: "HTTP_502" }).text, /\(HTTP_502\)$/);
  assert.deepEqual(connectionTestView(undefined, undefined), { status: "unknown", text: adminErrorMessage("NETWORK_ERROR") });
  assert.deepEqual(connectionTestView(403, { code: "FORBIDDEN" }), { status: "unknown", text: adminErrorMessage("FORBIDDEN") });
  assert.equal(connectionTestView(500, { status: "ok" }).status, "unknown");
  assert.equal(connectionTestView(200, null).status, "unknown");
  assert.match(connectionTestView(400, { code: "CREDENTIALS_MISSING" }).text, /ذخیره/);
});

test("collectionActionUrl joins serverURL, api route, collection and action", () => {
  assert.equal(collectionActionUrl({ serverURL: "https://cms.example.com/", api: "/api" }, "payment-methods", "test-connection"), "https://cms.example.com/api/payment-methods/test-connection");
});
