import assert from "node:assert/strict";
import test from "node:test";

import { CompactEncrypt, importSPKI } from "jose";

import { createSealer } from "../../dist/index.js";
import { createOpener } from "../../dist/open/index.js";
import { flipPart, keyPair, rewriteHeader } from "./fixtures.mjs";

const SECRET = "S3cr3t-ﺱﺭ-value-9f2c";
const PURPOSE = "nexload:test";
const { publicKey, privateKey } = keyPair();
const sealer = createSealer({ publicKey, purpose: PURPOSE });
const opener = createOpener({ privateKeys: [privateKey], purpose: PURPOSE });

/** Every string reachable from an error: message, stack, own props, cause chain. */
function texts(error, seen = new Set()) {
  if (error === null || error === undefined || seen.has(error)) return [];
  if (typeof error !== "object") return [String(error)];
  seen.add(error);
  const out = [String(error.message), String(error.stack), String(error)];
  for (const key of Object.getOwnPropertyNames(error)) {
    const value = error[key];
    out.push(...(typeof value === "object" ? texts(value, seen) : [String(value)]));
  }
  return out;
}

async function capture(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("expected a rejection");
}

/** A token with this package's header but an arbitrary plaintext. */
async function rawToken(bytes) {
  const key = await importSPKI(publicKey, "ECDH-ES");
  return new CompactEncrypt(bytes).setProtectedHeader({ alg: "ECDH-ES", enc: "A256GCM", kid: await sealer.keyId(), purpose: PURPOSE }).encrypt(key);
}

test("no failure path leaks the plaintext", async () => {
  const token = await sealer.seal({ apiKey: SECRET });
  const circular = { apiKey: SECRET };
  circular.self = circular;
  const errors = [
    await capture(opener.open(flipPart(token, 3))),
    await capture(opener.open(flipPart(token, 4))),
    await capture(opener.open(rewriteHeader(token, (h) => ({ ...h, extra: 1 })))),
    await capture(createOpener({ privateKeys: [privateKey], purpose: "nexload:other" }).open(token)),
    await capture(createOpener({ privateKeys: [keyPair().privateKey], purpose: PURPOSE }).open(token)),
    await capture(opener.open(await rawToken(new TextEncoder().encode(`not json ${SECRET}`)))),
    await capture(opener.open(await rawToken(new Uint8Array([0xff, 0xfe, ...new TextEncoder().encode(SECRET)])))),
    await capture(sealer.seal(circular)),
    await capture(sealer.seal(10n)),
  ];
  for (const error of errors) {
    assert.equal(error.name, "SealError");
    for (const text of texts(error)) assert.ok(!text.includes(SECRET), `leak in ${error.code}: ${text.slice(0, 80)}`);
  }
});

test("a JSON parse failure has no cause", async () => {
  const error = await capture(opener.open(await rawToken(new TextEncoder().encode(`{${SECRET}`))));
  assert.equal(error.code, "SEAL_INVALID");
  assert.equal(error.cause, undefined);
});
