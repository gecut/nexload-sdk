import { SealError } from "./errors.js";

const PUBLIC_PEM = /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----$/;
const PRIVATE_PEM = /^-----BEGIN PRIVATE KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PRIVATE KEY-----$/;

/** Turns literal `\n` sequences (one-line env values) and CRLF into newlines and trims. */
export function normalizePem(input: string): string {
  return input.replaceAll("\\n", "\n").replaceAll("\r\n", "\n").trim();
}

/**
 * The normalized PEM, or `SEAL_KEY_INVALID` when it is not an SPKI public key (`kind: "public"`) or
 * a PKCS#8 private key (`kind: "private"`). Shape only: whether it imports is checked on first use.
 */
export function readPem(input: unknown, kind: "private" | "public"): string {
  if (typeof input !== "string") throw new SealError("SEAL_KEY_INVALID");

  const pem = normalizePem(input);

  if (!(kind === "public" ? PUBLIC_PEM : PRIVATE_PEM).test(pem)) throw new SealError("SEAL_KEY_INVALID");

  return pem;
}
