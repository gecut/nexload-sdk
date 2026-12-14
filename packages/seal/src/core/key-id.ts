import { calculateJwkThumbprint, exportJWK } from "jose";

import { SealError } from "./errors.js";

/**
 * RFC 7638 SHA-256 thumbprint of the key's public X25519 JWK (`kty`, `crv`, `x`). Works for a public
 * key and for an extractable private key, which yields the same id. `SEAL_KEY_INVALID` for any other
 * key type.
 */
export async function keyIdOf(key: CryptoKey): Promise<string> {
  const { kty, crv, x } = await exportJWK(key);

  if (kty !== "OKP" || crv !== "X25519" || typeof x !== "string") throw new SealError("SEAL_KEY_INVALID");

  return calculateJwkThumbprint({ kty, crv, x }, "sha256");
}
