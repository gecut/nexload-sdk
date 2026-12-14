import assert from "node:assert/strict";
import test from "node:test";

import { createSealer, readSealHeader, SealError } from "../../dist/index.js";
import { decodeHeader, escaped, GARBAGE_PUBLIC_PEM, keyPair, p256KeyPair, sealCode } from "./fixtures.mjs";

const { publicKey, privateKey } = keyPair();
const PURPOSE = "nexload:test";

test("token is JWE compact with the documented protected header", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  const token = await sealer.seal({ apiKey: "k" });
  const parts = token.split(".");
  assert.equal(parts.length, 5);
  assert.equal(parts[1], "", "ECDH-ES (direct) has an empty encrypted-key part");
  const header = decodeHeader(token);
  assert.equal(header.alg, "ECDH-ES");
  assert.equal(header.enc, "A256GCM");
  assert.equal(header.purpose, PURPOSE);
  assert.equal(header.kid, await sealer.keyId());
  assert.match(header.kid, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(header.epk.crv, "X25519");
});

test("sealing the same value twice gives different tokens", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  assert.notEqual(await sealer.seal("x"), await sealer.seal("x"));
});

test("values JSON cannot represent are SEAL_INVALID", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  const circular = {};
  circular.self = circular;
  for (const value of [undefined, () => 1, Symbol("s"), 10n, circular]) {
    await assert.rejects(sealer.seal(value), sealCode("SEAL_INVALID"));
  }
});

test("isSealed accepts own tokens and rejects the rest", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  const token = await sealer.seal({ a: 1 });
  assert.equal(await sealer.isSealed(token), true);
  const otherPurpose = await createSealer({ publicKey, purpose: "nexload:other" }).seal({ a: 1 });
  assert.equal(await sealer.isSealed(otherPurpose), false);
  const otherKey = await createSealer({ publicKey: keyPair().publicKey, purpose: PURPOSE }).seal({ a: 1 });
  assert.equal(await sealer.isSealed(otherKey), false);
  for (const garbage of ["", "plain secret", "a.b.c", "a.b.c.d.e", token.slice(0, 20), undefined, null, 42, {}]) {
    assert.equal(await sealer.isSealed(garbage), false, `garbage ${String(garbage)}`);
  }
});

test("purpose must be a non-empty string of at most 128 characters", () => {
  for (const purpose of ["", "   ", undefined, 7, "x".repeat(129)]) {
    assert.throws(() => createSealer({ publicKey, purpose }), TypeError);
  }
});

test("malformed PEM is refused synchronously", () => {
  for (const bad of ["", "not a key", privateKey, undefined]) {
    assert.throws(() => createSealer({ publicKey: bad, purpose: PURPOSE }), sealCode("SEAL_KEY_INVALID"));
  }
});

test("a well-shaped PEM that does not import rejects every call", async () => {
  const sealer = createSealer({ publicKey: GARBAGE_PUBLIC_PEM, purpose: PURPOSE });
  await assert.rejects(sealer.seal("x"), sealCode("SEAL_KEY_INVALID"));
  await assert.rejects(sealer.seal("x"), sealCode("SEAL_KEY_INVALID"));
  await assert.rejects(sealer.keyId(), sealCode("SEAL_KEY_INVALID"));
});

test("a non-X25519 key is refused", async () => {
  const sealer = createSealer({ publicKey: p256KeyPair().publicKey, purpose: PURPOSE });
  await assert.rejects(sealer.seal("x"), sealCode("SEAL_KEY_INVALID"));
});

test("a PEM with literal \\n sequences works and gives the same kid", async () => {
  const plain = createSealer({ publicKey, purpose: PURPOSE });
  const oneLine = createSealer({ publicKey: escaped(publicKey), purpose: PURPOSE });
  assert.equal(await oneLine.keyId(), await plain.keyId());
  assert.equal(await plain.isSealed(await oneLine.seal({ ok: true })), true);
});

test("errors are SealError instances", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  await assert.rejects(sealer.seal(undefined), (error) => error instanceof SealError);
});

test("readSealHeader returns kid and purpose", async () => {
  const sealer = createSealer({ publicKey, purpose: PURPOSE });
  const token = await sealer.seal({ apiKey: "k" });
  assert.deepEqual(readSealHeader(token), { kid: await sealer.keyId(), purpose: PURPOSE });
});

test("readSealHeader returns undefined for garbage", () => {
  for (const value of ["", "garbage", "a.b.c.d.e", "a..c.d.e", 42, null, undefined]) assert.equal(readSealHeader(value), undefined);
});
