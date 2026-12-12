import assert from "node:assert/strict";
import test from "node:test";

import { generateSealKeyPair, sealCredentials } from "../../dist/index.js";
import { openCredentials } from "../../dist/server/index.js";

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
