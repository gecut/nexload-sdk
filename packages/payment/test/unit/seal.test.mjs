import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { generateSealKeyPair, sealCredentials } from "../../dist/index.js";
import { openCredentials } from "../../dist/server/index.js";

const toBase64Url = (b) => Buffer.from(b).toString("base64url");
const fromBase64Url = (t) => new Uint8Array(Buffer.from(t, "base64url"));
const code = (c) => (e) => e.code === c;

test("round trip", () => {
  const k = generateSealKeyPair();
  const blob = sealCredentials({ merchant: "abc" }, k);
  assert.ok(blob.startsWith(`v1.${k.keyId}.`));
  assert.equal(blob.split(".").length, 5);
  assert.deepEqual(openCredentials(blob, [k]), { merchant: "abc" });
});

test("key pair is base64url and keyId is 8 bytes", () => {
  const k = generateSealKeyPair();
  for (const v of [k.keyId, k.publicKey, k.privateKey]) assert.match(v, /^[A-Za-z0-9_-]+$/);
  assert.equal(k.keyId.length, 11);
  assert.equal(k.publicKey.length, 43);
  assert.equal(k.privateKey.length, 43);
});

test("two seals of same input differ", () => {
  const k = generateSealKeyPair();
  const a = sealCredentials({ a: 1 }, k);
  const b = sealCredentials({ a: 1 }, k);
  assert.notEqual(a, b);
  assert.deepEqual(openCredentials(a, [k]), openCredentials(b, [k]));
});

test("unknown key id", () => {
  const blob = sealCredentials({ a: 1 }, generateSealKeyPair());
  assert.throws(() => openCredentials(blob, [generateSealKeyPair()]), code("SEAL_KEY_UNKNOWN"));
});

test("tampered ciphertext", () => {
  const k = generateSealKeyPair();
  const blob = sealCredentials({ a: 1 }, k);
  // Flip a character inside the ciphertext body (not the final char, whose low bits may be padding).
  const at = blob.length - 5;
  const flipped = blob.slice(0, at) + (blob[at] === "A" ? "B" : "A") + blob.slice(at + 1);
  assert.throws(() => openCredentials(flipped, [k]), code("SEAL_INVALID"));
  // A non-canonical final char is rejected too.
  const padded = blob.slice(0, -1) + (blob.at(-1) === "A" ? "B" : "A");
  assert.throws(() => openCredentials(padded, [k]), code("SEAL_INVALID"));
});

test("keyId swapped to another listed key", () => {
  const k1 = generateSealKeyPair();
  const k2 = generateSealKeyPair();
  const parts = sealCredentials({ a: 1 }, k1).split(".");
  parts[1] = k2.keyId;
  assert.throws(() => openCredentials(parts.join("."), [k1, k2]), code("SEAL_INVALID"));
});

test("AAD binds the key id", () => {
  const k = generateSealKeyPair();
  const recipient = fromBase64Url(k.publicKey);
  const eph = x25519.keygen();
  const key = hkdf(
    sha256,
    x25519.getSharedSecret(eph.secretKey, recipient),
    concatBytes(eph.publicKey, recipient),
    utf8ToBytes("nexload-payment-seal-v1"),
    32,
  );
  const nonce = randomBytes(24);
  const build = (aadKeyId) =>
    [
      "v1",
      k.keyId,
      toBase64Url(eph.publicKey),
      toBase64Url(nonce),
      toBase64Url(
        xchacha20poly1305(key, nonce, utf8ToBytes(`v1.${aadKeyId}`)).encrypt(utf8ToBytes('{"a":1}')),
      ),
    ].join(".");
  // Control: identical construction with the right AAD opens.
  assert.deepEqual(openCredentials(build(k.keyId), [k]), { a: 1 });
  // Only the AAD differs.
  assert.throws(() => openCredentials(build("other"), [k]), code("SEAL_INVALID"));
});

test("keyId is SHA-256 of the raw public key bytes", () => {
  const k = generateSealKeyPair();
  const digest = createHash("sha256").update(Buffer.from(k.publicKey, "base64url")).digest();
  assert.equal(k.keyId, digest.subarray(0, 8).toString("base64url"));
});

test("sealCredentials rejects keyId that does not match publicKey", () => {
  const k = generateSealKeyPair();
  const other = generateSealKeyPair();
  assert.throws(
    () => sealCredentials({ a: 1 }, { keyId: other.keyId, publicKey: k.publicKey }),
    (e) => e instanceof TypeError && e.message === "sealCredentials: keyId does not match publicKey",
  );
});

test("openCredentials rejects a key whose keyId does not match its privateKey", () => {
  const k = generateSealKeyPair();
  const other = generateSealKeyPair();
  const blob = sealCredentials({ a: 1 }, k);
  assert.throws(
    () => openCredentials(blob, [k, { keyId: other.keyId, privateKey: k.privateKey }]),
    (e) => e instanceof TypeError,
  );
});

test("valid ciphertext with non-JSON plaintext leaks no plaintext", () => {
  const k = generateSealKeyPair();
  const recipient = fromBase64Url(k.publicKey);
  const eph = x25519.keygen();
  const key = hkdf(
    sha256,
    x25519.getSharedSecret(eph.secretKey, recipient),
    concatBytes(eph.publicKey, recipient),
    utf8ToBytes("nexload-payment-seal-v1"),
    32,
  );
  const nonce = randomBytes(24);
  const secret = "SUPERSECRETTOKEN{not json";
  const blob = [
    "v1",
    k.keyId,
    toBase64Url(eph.publicKey),
    toBase64Url(nonce),
    toBase64Url(xchacha20poly1305(key, nonce, utf8ToBytes(`v1.${k.keyId}`)).encrypt(utf8ToBytes(secret))),
  ].join(".");
  let caught;
  try {
    openCredentials(blob, [k]);
  } catch (e) {
    caught = e;
  }
  assert.ok(caught && caught.code === "SEAL_INVALID");
  for (let e = caught; e; e = e.cause) {
    assert.ok(!String(e.message).includes("SUPERSECRET"));
    assert.ok(!String(e.stack).includes("SUPERSECRET"));
    assert.ok(!JSON.stringify(e.details ?? {}).includes("SUPERSECRET"));
  }
  assert.equal(caught.cause, undefined);
});

test("malformed blobs are SEAL_INVALID", () => {
  const k = generateSealKeyPair();
  assert.throws(() => openCredentials("garbage", [k]), code("SEAL_INVALID"));
  assert.throws(() => openCredentials("v2.a.b.c.d", [k]), code("SEAL_INVALID"));
  assert.throws(() => openCredentials(`v1.${k.keyId}.!!.!!.!!`, [k]), code("SEAL_INVALID"));
});

test("rotation: old blob opens with list of keys", () => {
  const oldKey = generateSealKeyPair();
  const newKey = generateSealKeyPair();
  const oldBlob = sealCredentials({ n: "old" }, oldKey);
  const newBlob = sealCredentials({ n: "new" }, newKey);
  assert.deepEqual(openCredentials(oldBlob, [newKey, oldKey]), { n: "old" });
  assert.deepEqual(openCredentials(newBlob, [newKey, oldKey]), { n: "new" });
});
