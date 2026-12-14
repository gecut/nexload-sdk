import assert from "node:assert/strict";
import test from "node:test";

import { createSealer } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import { escaped, GARBAGE_PRIVATE_PEM, keyPair, p256KeyPair, sealCode } from "./fixtures.mjs";

const PURPOSE = "nexload:test";
const oldKeys = keyPair();
const newKeys = keyPair();
const oldSealer = createSealer({ publicKey: oldKeys.publicKey, purpose: PURPOSE });
const newSealer = createSealer({ publicKey: newKeys.publicKey, purpose: PURPOSE });

test("a token sealed with the old key opens while both keys are configured", async () => {
  const opener = createOpener({ privateKeys: [newKeys.privateKey, oldKeys.privateKey], purpose: PURPOSE });
  assert.deepEqual(await opener.open(await oldSealer.seal({ v: "old" })), { v: "old" });
  assert.deepEqual(await opener.open(await newSealer.seal({ v: "new" })), { v: "new" });
  assert.deepEqual(await opener.keyIds(), [await newSealer.keyId(), await oldSealer.keyId()]);
});

test("unknown kid is SEAL_KEY_UNKNOWN", async () => {
  const opener = createOpener({ privateKeys: [newKeys.privateKey], purpose: PURPOSE });
  await assert.rejects(opener.open(await oldSealer.seal({ v: "old" })), sealCode("SEAL_KEY_UNKNOWN"));
});

test("a pinned kid that matches its key works", async () => {
  const opener = createOpener({ privateKeys: [{ pem: newKeys.privateKey, kid: await newSealer.keyId() }], purpose: PURPOSE });
  assert.equal(await opener.open(await newSealer.seal("x")), "x");
});

test("a private key that does not match its pinned kid rejects every call", async () => {
  const opener = createOpener({ privateKeys: [{ pem: newKeys.privateKey, kid: await oldSealer.keyId() }], purpose: PURPOSE });
  await assert.rejects(opener.open(await newSealer.seal("x")), sealCode("SEAL_KEY_INVALID"));
  await assert.rejects(opener.keyIds(), sealCode("SEAL_KEY_INVALID"));
});

test("duplicate keys are refused synchronously, also when one is \\n-escaped", () => {
  assert.throws(() => createOpener({ privateKeys: [newKeys.privateKey, newKeys.privateKey], purpose: PURPOSE }), sealCode("SEAL_KEY_INVALID"));
  assert.throws(
    () => createOpener({ privateKeys: [newKeys.privateKey, escaped(newKeys.privateKey)], purpose: PURPOSE }),
    sealCode("SEAL_KEY_INVALID"),
  );
});

test("malformed PEM is refused synchronously", () => {
  for (const bad of ["", "nope", newKeys.publicKey, 5, { pem: "nope", kid: "x" }, { pem: newKeys.privateKey }]) {
    assert.throws(() => createOpener({ privateKeys: [bad], purpose: PURPOSE }), sealCode("SEAL_KEY_INVALID"));
  }
});

test("a well-shaped PEM that does not import rejects every call", async () => {
  const opener = createOpener({ privateKeys: [GARBAGE_PRIVATE_PEM], purpose: PURPOSE });
  const token = await newSealer.seal("x");
  await assert.rejects(opener.open(token), sealCode("SEAL_KEY_INVALID"));
  await assert.rejects(opener.open(token), sealCode("SEAL_KEY_INVALID"));
});

test("a non-X25519 private key is refused", async () => {
  const opener = createOpener({ privateKeys: [p256KeyPair().privateKey], purpose: PURPOSE });
  await assert.rejects(opener.keyIds(), sealCode("SEAL_KEY_INVALID"));
});
