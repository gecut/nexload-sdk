import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { createLocalReq } from "payload";

import { generateKeyPairSync } from "node:crypto";

import { transition } from "@nexload-sdk/payload-db";
import { createSealer } from "@nexload-sdk/seal";
import { createOpener } from "@nexload-sdk/seal/open";

import { isPaymentError, PAYMENT_SEAL_PURPOSE } from "../../dist/index.js";

import { createPaymentTestPayload } from "./fixture.mjs";

const dir = await mkdtemp(path.join(tmpdir(), "payment-collections-"));
const { payload, keys, serviceToken, owner, admin, client, logs, destroy } = await createPaymentTestPayload({ dir });
const sealer = createSealer({ publicKey: keys.publicKey, purpose: PAYMENT_SEAL_PURPOSE });
const opener = createOpener({ privateKeys: [keys.privateKey], purpose: PAYMENT_SEAL_PURPOSE });
const openCredentials = (token) => opener.open(token);

test.after(async () => {
  await destroy();
  await rm(dir, { recursive: true, force: true });
});

const money = (amount, unit = "IRR") => ({ amount, unit });
const paymentCode = (code) => (error) => isPaymentError(error) && error.code === code;
/** A refused write of a method: the admin reads the message and the code, a Local API caller finds the `PaymentError` in `cause`. */
const refusedWrite = (reason) => (error) => {
  assert.equal(paymentCode("INVALID_CREDENTIALS")(error.cause), true);
  assert.equal(error.status, 422);
  assert.equal(error.isPublic, true);
  assert.match(error.message, /[\u0600-\u06FF]/);
  assert.equal(error.data.code, "INVALID_CREDENTIALS");
  if (reason !== undefined) assert.equal(error.data.reason, reason);

  return true;
};
const rawMethod = (id) => payload.db.findOne({ collection: "payment-methods", where: { id: { equals: id } } });

let seq = 0;

function createMethod(data = {}) {
  return payload.create({
    collection: "payment-methods",
    data: { type: "mock", title: "Mock", isEnabled: true, mode: "sandbox", ...((data.type ?? "mock") === "mock" ? { credentialsInput: { merchant: "m" } } : {}), ...data },
  });
}

function createInvoice(data = {}) {
  seq += 1;

  return payload.create({
    collection: "payment-invoices",
    data: { ref: { type: "order", refId: `order-${seq}` }, owner: owner.id, amount: money(10_000), ...data },
  });
}

async function createAttempt(data = {}) {
  const invoice = data.invoice ?? (await createInvoice()).id;
  const method = data.method ?? (await createMethod()).id;

  return payload.create({
    collection: "payment-attempts",
    data: {
      methodSnapshot: { type: "mock", title: "Mock", adjustmentPercent: 0 },
      baseAmount: money(10_000),
      adjustmentAmount: money(0),
      payableAmount: money(10_000),
      idempotencyKey: `key-${(seq += 1)}`,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      ...data,
      invoice,
      method,
    },
  });
}

test("credentials are sealed and never readable", async () => {
  const m = await createMethod({ credentialsInput: { merchant: "secret-m" } });
  const asAdmin = await payload.findByID({ collection: "payment-methods", id: m.id, overrideAccess: false, user: admin });
  const viaShowHidden = await payload.findByID({ collection: "payment-methods", id: m.id, showHiddenFields: true });

  for (const doc of [m, asAdmin, viaShowHidden]) {
    assert.equal(doc.sealedCredentials, undefined);
    assert.equal(doc.credentialsInput, undefined);
    assert.equal(JSON.stringify(doc).includes("secret-m"), false);
  }

  assert.equal(asAdmin.hasCredentials, true);

  const raw = await rawMethod(m.id);

  assert.equal(raw.credentialsInput, undefined);
  assert.deepEqual(await openCredentials(raw.sealedCredentials), { merchant: "secret-m" });
});

test("non-admins cannot read methods", async () => {
  const m = await createMethod();

  await assert.rejects(
    payload.findByID({ collection: "payment-methods", id: m.id, overrideAccess: false, user: owner }),
    { name: "Forbidden" },
  );
});

test("invalid credentials rejected", async () => {
  await assert.rejects(createMethod({ credentialsInput: {} }), refusedWrite());
  await assert.rejects(createMethod({ credentialsInput: { merchant: 42 } }), (error) => {
    assert.equal(refusedWrite()(error), true);
    assert.equal(JSON.stringify({ message: error.message, data: error.data, details: error.cause.details }).includes("42"), false);

    return true;
  });
});

test("empty credentialsInput keeps existing blob", async () => {
  const m = await createMethod({ credentialsInput: { merchant: "first" } });
  const before = (await rawMethod(m.id)).sealedCredentials;

  await payload.update({ collection: "payment-methods", id: m.id, data: { title: "Renamed" } });
  await payload.update({ collection: "payment-methods", id: m.id, data: { credentialsInput: null } });

  const after = await rawMethod(m.id);

  assert.equal(after.title, "Renamed");
  assert.equal(after.sealedCredentials, before);
  assert.equal(after.hasCredentials, true);

  await payload.update({ collection: "payment-methods", id: m.id, data: { credentialsInput: { merchant: "second" } } });

  const replaced = await rawMethod(m.id);

  assert.notEqual(replaced.sealedCredentials, before);
  assert.deepEqual(await openCredentials(replaced.sealedCredentials), { merchant: "second" });
});

test("a blob sealed in the browser is stored as is; CMS never sees the plaintext", async () => {
  const blob = await sealer.seal({ merchant: "browser-m" });
  const m = await payload.create({
    collection: "payment-methods",
    overrideAccess: false,
    user: admin,
    data: { type: "mock", title: "Sealed in browser", mode: "sandbox", credentialsInput: blob },
  });
  const raw = await rawMethod(m.id);

  assert.equal(raw.sealedCredentials, blob);
  assert.equal(raw.hasCredentials, true);
  assert.deepEqual(await openCredentials(raw.sealedCredentials), { merchant: "browser-m" });
});

test("a pre-sealed input must be a token for the configured key and purpose", async () => {
  const pem = () =>
    generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const foreignKey = await createSealer({ publicKey: pem().publicKey, purpose: PAYMENT_SEAL_PURPOSE }).seal({ merchant: "m" });
  const foreignPurpose = await createSealer({ publicKey: keys.publicKey, purpose: "nexload:other" }).seal({ merchant: "m" });
  const token = await sealer.seal({ merchant: "m" });
  const parts = token.split(".");

  for (const credentialsInput of ["not-a-blob", foreignKey, foreignPurpose, `${parts.slice(0, 4).join(".")}`, `${token}.extra`]) {
    await assert.rejects(createMethod({ credentialsInput }), refusedWrite());
  }
  // Card-to-card has no provider credentials to seal.
  await assert.rejects(createMethod({ type: "card-to-card", credentialsInput: token }), refusedWrite());
});

test("changing the method type clears the stored blob", async () => {
  const m = await createMethod({ credentialsInput: { merchant: "first" } });

  await payload.update({ collection: "payment-methods", id: m.id, data: { type: "card-to-card" } });

  const raw = await rawMethod(m.id);

  assert.equal(raw.sealedCredentials ?? null, null);
  assert.equal(raw.hasCredentials, false);
});

test("a provider method without credentials cannot be enabled", async () => {
  const update = (id, data) => payload.update({ collection: "payment-methods", id, data });

  await assert.rejects(createMethod({ credentialsInput: undefined }), refusedWrite("missing"));

  const draft = await createMethod({ credentialsInput: undefined, isEnabled: false });

  await assert.rejects(update(draft.id, { isEnabled: true }), refusedWrite("missing"));
  assert.equal((await rawMethod(draft.id)).isEnabled, false);
  await update(draft.id, { isEnabled: true, credentialsInput: { merchant: "m" } });
  assert.equal((await rawMethod(draft.id)).isEnabled, true);

  // The provider changes under an enabled method: its credentials belong to the old one.
  const card = await createMethod({ type: "card-to-card", title: "Card", cards: [{ number: "6037991234567890", holderName: "Ali", bankName: "Melli" }] });

  await assert.rejects(update(card.id, { type: "mock" }), refusedWrite("missing"));
});

test("a copy of an enabled method holds no credentials, so it is refused until it is disabled", async () => {
  const source = await createMethod();

  await assert.rejects(payload.duplicate({ collection: "payment-methods", id: source.id }), refusedWrite("missing"));

  const copy = await payload.duplicate({ collection: "payment-methods", id: source.id, data: { isEnabled: false } });

  assert.equal((await rawMethod(copy.id)).hasCredentials, false);
});

test("an enabled method from before the rule can still be edited and disabled", async () => {
  const method = await createMethod();

  await payload.db.updateOne({ collection: "payment-methods", where: { id: { equals: method.id } }, data: { sealedCredentials: null, hasCredentials: false }, returning: false });
  await payload.update({ collection: "payment-methods", id: method.id, data: { title: "Renamed" } });
  await payload.update({ collection: "payment-methods", id: method.id, data: { isEnabled: false } });

  const raw = await rawMethod(method.id);

  assert.deepEqual([raw.title, raw.isEnabled], ["Renamed", false]);
});

test("sealedCredentials and hasCredentials cannot be written by admins directly", async () => {
  const m = await payload.create({
    collection: "payment-methods",
    overrideAccess: false,
    user: admin,
    data: { type: "mock", title: "Forged", mode: "sandbox", sealedCredentials: "forged", hasCredentials: true },
  });
  const raw = await rawMethod(m.id);

  assert.equal(raw.sealedCredentials ?? null, null);
  assert.equal(raw.hasCredentials, false);
});

test("method type options are the registered types plus card-to-card", async () => {
  const c2c = await createMethod({ type: "card-to-card", title: "Card", cards: [{ number: "6037991234567890", holderName: "Ali", bankName: "Melli", isEnabled: true }] });

  assert.equal(c2c.type, "card-to-card");
  assert.equal(c2c.cards.length, 1);
  await assert.rejects(createMethod({ type: "zibal" }), { name: "ValidationError" });
});

test("adjustmentPercent bounds", async () => {
  for (const adjustmentPercent of [-100, 100.5, -120, 1.234]) {
    await assert.rejects(createMethod({ adjustmentPercent }), { name: "ValidationError" }, String(adjustmentPercent));
  }

  for (const adjustmentPercent of [-99.99, 100, 0, 2.5]) {
    const m = await createMethod({ adjustmentPercent });

    assert.equal(m.adjustmentPercent, adjustmentPercent);
  }

  assert.equal((await createMethod()).adjustmentPercent, 0);
});

test("operations reject a missing or wrong service token", async () => {
  const input = { attemptId: "987654", authority: "A", redirect: { method: "GET", url: "https://pay.example/1" } };
  const rejectsWith = (status, code) => (error) => {
    assert.equal(error.status, status);
    assert.equal(error.code, code);

    return true;
  };

  await assert.rejects(client.payment.attachAuthority(input), rejectsWith(401, "UNAUTHORIZED"));
  await assert.rejects(
    client.payment.attachAuthority(input, { headers: { Authorization: "Bearer wrong-token" } }),
    rejectsWith(401, "UNAUTHORIZED"),
  );
  await assert.rejects(
    client.payment.attachAuthority(input, { headers: { Authorization: `Bearer ${serviceToken}x` } }),
    rejectsWith(401, "UNAUTHORIZED"),
  );

  const { token } = await payload.login({
    collection: "users",
    data: { email: "admin@example.com", password: "secret-password-123" },
  });

  await assert.rejects(
    client.payment.attachAuthority(input, { headers: { Authorization: `JWT ${token}` } }),
    rejectsWith(403, "FORBIDDEN"),
  );

  // The right token reaches the handler, which finds no such attempt.
  await assert.rejects(
    client.payment.attachAuthority(input, { headers: { Authorization: `Bearer ${serviceToken}` } }),
    rejectsWith(404, "ATTEMPT_NOT_FOUND"),
  );

  assert.equal(JSON.stringify(logs).includes(serviceToken), false);
  assert.ok(logs.some((entry) => entry.event === "payment.service_token.rejected"));
});

test("all contract operations are mounted", () => {
  // One endpoint serves the whole contract; its path names every operation.
  const { path } = payload.config.endpoints.find((e) => e.method === "post" && e.path.startsWith("/operations/"));
  const names = /\((.*)\)$/.exec(path)[1].split("|");

  for (const name of [
    "listMethods", "startAttempt", "attachAuthority", "failAttempt", "beginVerify", "recordVerification",
    "submitCardToCard", "withdrawCardToCard", "listStuckAttempts", "claimTasks", "reportTask",
  ]) {
    assert.ok(names.includes(`payment/${name}`), name);
  }
});

test("transition returns null when status already moved", async () => {
  const attempt = await createAttempt();
  const req = await createLocalReq({}, payload);

  assert.equal(attempt.status, "created");

  const first = await transition(req, "payment-attempts", attempt.id, "created", { status: "redirected", authority: "AUTH-1" });

  assert.equal(first.status, "redirected");
  assert.equal(first.authority, "AUTH-1");

  const second = await transition(req, "payment-attempts", attempt.id, "created", { status: "failed", failureCode: "X" });

  assert.equal(second, null);

  const third = await transition(req, "payment-attempts", attempt.id, ["created", "redirected"], { status: "verifying" });

  assert.equal(third.status, "verifying");

  const stored = await payload.findByID({ collection: "payment-attempts", id: attempt.id });

  assert.equal(stored.status, "verifying");
  assert.equal(stored.authority, "AUTH-1");
  assert.equal(stored.failureCode ?? null, null);
});

test("idempotencyScope is unique per invoice", async () => {
  const invoice = (await createInvoice()).id;
  const method = (await createMethod()).id;
  const first = await createAttempt({ invoice, method, idempotencyKey: "same" });

  assert.equal(first.idempotencyScope, `${invoice}:same`);
  await assert.rejects(createAttempt({ invoice, method, idempotencyKey: "same" }), { name: "ValidationError" });

  const otherInvoice = (await createInvoice()).id;

  await createAttempt({ invoice: otherInvoice, method, idempotencyKey: "same" });
});

test("authority is unique per provider type; null authorities never collide", async () => {
  const snapshot = (type) => ({ type, title: type, adjustmentPercent: 0 });
  const first = await createAttempt({ authority: "AUTH-X" });

  assert.equal(first.authorityKey, "mock:AUTH-X");
  await assert.rejects(createAttempt({ authority: "AUTH-X" }), { name: "ValidationError" });

  // Setting a taken authority later through an update is refused too.
  const late = await createAttempt();

  await assert.rejects(
    payload.update({ collection: "payment-attempts", id: late.id, data: { authority: "AUTH-X" } }),
    { name: "ValidationError" },
  );

  const other = await createAttempt({ authority: "AUTH-X", methodSnapshot: snapshot("zibal") });

  assert.equal(other.authorityKey, "zibal:AUTH-X");

  for (let i = 0; i < 3; i++) assert.equal((await createAttempt()).authorityKey ?? null, null);

  const updated = await payload.update({ collection: "payment-attempts", id: late.id, data: { authority: "AUTH-Y" } });

  assert.equal(updated.authorityKey, "mock:AUTH-Y");
});

test("verification successKey is unique", async () => {
  const attempt = (await createAttempt()).id;
  const row = (successKey) =>
    payload.create({
      collection: "payment-verifications",
      data: { attempt, provider: "mock", authority: "A", outcome: successKey ? "succeeded" : "failed", receivedAt: new Date().toISOString(), successKey },
    });

  await row("mock:A");
  await row(null);
  await row(null);
  await assert.rejects(row("mock:A"), { name: "ValidationError" });
});

test("owners read only their own invoices; admins read all", async () => {
  const mine = await createInvoice();
  const stranger = { ...(await payload.create({ collection: "users", data: { email: "x@example.com", password: "secret-password-123", roles: ["customer"] } })), collection: "users" };

  const asOwner = await payload.find({ collection: "payment-invoices", overrideAccess: false, user: owner, where: { id: { equals: mine.id } } });
  const asStranger = await payload.find({ collection: "payment-invoices", overrideAccess: false, user: stranger, where: { id: { equals: mine.id } } });
  const asAdmin = await payload.find({ collection: "payment-invoices", overrideAccess: false, user: admin, where: { id: { equals: mine.id } } });

  assert.equal(asOwner.totalDocs, 1);
  assert.equal(asStranger.totalDocs, 0);
  assert.equal(asAdmin.totalDocs, 1);

  await assert.rejects(
    payload.update({ collection: "payment-invoices", id: mine.id, overrideAccess: false, user: admin, data: { status: "paid" } }),
    { name: "Forbidden" },
  );
  await assert.rejects(
    payload.create({ collection: "payment-verifications", overrideAccess: false, user: admin, data: {} }),
    { name: "Forbidden" },
  );
});

test("invoice defaults", async () => {
  const invoice = await createInvoice();

  assert.equal(invoice.status, "open");
  assert.equal(invoice.delivery.status, "not-required");
  assert.deepEqual({ amount: invoice.amount.amount, unit: invoice.amount.unit }, money(10_000));
  await assert.rejects(createInvoice({ owner: undefined }), { name: "ValidationError" });
});
