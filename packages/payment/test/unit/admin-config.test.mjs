import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { generateSealKeyPair, mockDescriptor } from "../../dist/index.js";
import {
  adminActionUrl,
  adminErrorMessage,
  buildRefundBody,
  credentialsState,
  readInvoiceItems,
  savedFilterHref,
  sealCredentialInputs,
} from "../../dist/payload/client/helpers.js";
import { paymentPlugin } from "../../dist/payload/index.js";
import { openCredentials } from "../../dist/server/index.js";

const CLIENT = "@nexload-sdk/payment/payload/client";
const keys = generateSealKeyPair();
const OVERDUE_MS = 3 * 24 * 60 * 60 * 1000;

const config = await paymentPlugin({
  sealPublicKey: { keyId: keys.keyId, publicKey: keys.publicKey },
  serviceToken: randomBytes(32).toString("base64url"),
  ownerCollection: "users",
  isAdmin: () => true,
  methodTypes: [mockDescriptor],
  cardToCard: { enabled: true },
  overdueDeliveryMs: OVERDUE_MS,
})({ collections: [{ slug: "users", auth: true, fields: [] }] });

const collection = (slug) => config.collections.find((candidate) => candidate.slug === slug);
const field = (slug, name) => collection(slug).fields.find((candidate) => candidate.name === name);

test("credentialsInput renders CredentialsField with the public key and the descriptor's keys", () => {
  const credentials = field("payment-methods", "credentialsInput");

  assert.equal(credentials.admin.components.Field.path, `${CLIENT}#CredentialsField`);
  assert.deepEqual(credentials.admin.components.Field.clientProps, {
    sealPublicKey: { keyId: keys.keyId, publicKey: keys.publicKey },
    methodTypes: { mock: [{ name: "merchant", required: true }] },
  });
  const sealed = sealCredentialInputs({ merchant: "m" }, [{ name: "merchant", required: true }], keys).blob;

  assert.equal(credentials.validate(sealed), true);
  assert.equal(credentials.validate(null), true);
  assert.equal(credentials.validate({ merchant: "local-api" }), true);
  assert.equal(typeof credentials.validate("incomplete"), "string");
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

const MERCHANT_FIELDS = [{ name: "merchant", required: true }, { name: "terminal", required: false }];

test("sealCredentialInputs seals only a complete input and never echoes plaintext", () => {
  const key = { keyId: keys.keyId, publicKey: keys.publicKey };

  assert.deepEqual(sealCredentialInputs({}, MERCHANT_FIELDS, key), { status: "empty" });
  assert.deepEqual(sealCredentialInputs({ merchant: "  " }, MERCHANT_FIELDS, key), { status: "empty" });
  assert.deepEqual(sealCredentialInputs({ terminal: "t-1" }, MERCHANT_FIELDS, key), { status: "incomplete", missing: ["merchant"] });

  const sealed = sealCredentialInputs({ merchant: "secret-m", terminal: "" }, MERCHANT_FIELDS, key);

  assert.equal(sealed.status, "sealed");
  assert.equal(sealed.blob.includes("secret-m"), false);
  assert.deepEqual(openCredentials(sealed.blob, [keys]), { merchant: "secret-m" });
  // Keys outside the descriptor are dropped.
  assert.deepEqual(openCredentials(sealCredentialInputs({ merchant: "m", extra: "x" }, MERCHANT_FIELDS, key).blob, [keys]), { merchant: "m" });
});

test("credentialsState: set, replacing, or new", () => {
  assert.equal(credentialsState({ hasCredentials: true, replacing: false }), "set");
  assert.equal(credentialsState({ hasCredentials: true, replacing: true }), "editing");
  assert.equal(credentialsState({ hasCredentials: false, replacing: false }), "editing");
});

test("adminErrorMessage maps endpoint codes to readable messages", () => {
  assert.match(adminErrorMessage("REFUND_EXCEEDS_PAID"), /more than/i);
  assert.match(adminErrorMessage("REFUND_NOT_SUPPORTED"), /provider/i);
  assert.match(adminErrorMessage("ITEMS_SUM_MISMATCH"), /items/i);
  assert.match(adminErrorMessage("INVALID_TRANSITION"), /no longer/i);
  assert.match(adminErrorMessage("FORBIDDEN"), /admin/i);
  assert.match(adminErrorMessage("SOMETHING_NEW"), /SOMETHING_NEW/);
  assert.match(adminErrorMessage(undefined), /unexpected/i);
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
