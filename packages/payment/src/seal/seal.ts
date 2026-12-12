import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { fromBase64Url, toBase64Url } from "./base64url.js";

export const SEAL_VERSION = "v1";
const HKDF_INFO = utf8ToBytes("nexload-payment-seal-v1");

export type SealKeyPair = { keyId: string; publicKey: string; privateKey: string };

/** First 8 bytes of SHA-256 over the raw 32-byte public key, base64url. */
export function deriveKeyId(publicKey: Uint8Array): string {
  return toBase64Url(sha256(publicKey).slice(0, 8));
}

export function deriveSealKey(
  sharedSecret: Uint8Array,
  ephemeralPublicKey: Uint8Array,
  recipientPublicKey: Uint8Array,
): Uint8Array {
  return hkdf(sha256, sharedSecret, concatBytes(ephemeralPublicKey, recipientPublicKey), HKDF_INFO, 32);
}

export function generateSealKeyPair(): SealKeyPair {
  const { secretKey, publicKey } = x25519.keygen();
  
  return { keyId: deriveKeyId(publicKey), publicKey: toBase64Url(publicKey), privateKey: toBase64Url(secretKey) };
}

export function sealCredentials(plain: unknown, key: { keyId: string; publicKey: string }): string {
  const recipientPublicKey = fromBase64Url(key.publicKey);

  if (key.keyId !== deriveKeyId(recipientPublicKey)) {
    throw new TypeError("sealCredentials: keyId does not match publicKey");
  }

  const ephemeral = x25519.keygen();
  const shared = x25519.getSharedSecret(ephemeral.secretKey, recipientPublicKey);
  const symmetricKey = deriveSealKey(shared, ephemeral.publicKey, recipientPublicKey);
  const nonce = randomBytes(24);
  const aad = utf8ToBytes(`${SEAL_VERSION}.${key.keyId}`);
  const ciphertext = xchacha20poly1305(symmetricKey, nonce, aad).encrypt(utf8ToBytes(JSON.stringify(plain)));

  return [
    SEAL_VERSION,
    key.keyId,
    toBase64Url(ephemeral.publicKey),
    toBase64Url(nonce),
    toBase64Url(ciphertext),
  ].join(".");
}

const EPHEMERAL_KEY_BYTES = 32;
const NONCE_BYTES = 24;
/** Poly1305 tag plus the shortest JSON value. */
const MIN_CIPHERTEXT_BYTES = 17;

function decodedLength(text: string): number | undefined {
  try {
    return fromBase64Url(text).length;
  } catch {
    // Not base64url: the caller treats the blob as malformed.
    return undefined;
  }
}

/**
 * Structural check of a sealed blob for `keyId`: version, key id and part sizes. It cannot tell
 * whether the ciphertext opens; only the private key holder (API) can.
 */
export function isSealedFor(blob: string, keyId: string): boolean {
  const parts = blob.split(".");

  if (parts.length !== 5 || parts[0] !== SEAL_VERSION || parts[1] !== keyId) return false;

  const [, , ephemeralText, nonceText, ciphertextText] = parts as [string, string, string, string, string];
  const ciphertextLength = decodedLength(ciphertextText);

  return (
    decodedLength(ephemeralText) === EPHEMERAL_KEY_BYTES &&
    decodedLength(nonceText) === NONCE_BYTES &&
    ciphertextLength !== undefined &&
    ciphertextLength >= MIN_CIPHERTEXT_BYTES
  );
}
