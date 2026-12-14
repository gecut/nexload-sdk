import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";

import { SealError } from "../../dist/index.js";

/** A fresh X25519 key pair as PEM: SPKI public, PKCS#8 private (what `openssl genpkey -algorithm X25519` gives). */
export function keyPair() {
  return generateKeyPairSync("x25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

/** A P-256 key pair: valid PEM, valid for ECDH-ES, but not X25519. */
export function p256KeyPair() {
  return generateKeyPairSync("ec", {
    namedCurve: "P-256",
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

/** PEM written on one line with literal `\n`, as env files often hold it. */
export const escaped = (pem) => pem.replaceAll("\n", "\\n");

/** `assert.rejects` / `assert.throws` matcher for a SealError with `code`. */
export const sealCode = (code) => (error) => {
  assert.ok(error instanceof SealError, `expected SealError, got ${error?.name}`);
  assert.equal(error.code, code);
  return true;
};

export const decodeHeader = (token) => JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));

/** Replaces the protected header with `change(header)`, keeping the other four parts. */
export function rewriteHeader(token, change) {
  const [, ...rest] = token.split(".");
  return [Buffer.from(JSON.stringify(change(decodeHeader(token)))).toString("base64url"), ...rest].join(".");
}

/** Changes the first character of part `index`, which always changes the decoded bytes. */
export function flipPart(token, index) {
  const parts = token.split(".");
  const part = parts[index];
  parts[index] = (part[0] === "A" ? "B" : "A") + part.slice(1);
  return parts.join(".");
}

export const GARBAGE_PUBLIC_PEM = "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----";
export const GARBAGE_PRIVATE_PEM = "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----";
