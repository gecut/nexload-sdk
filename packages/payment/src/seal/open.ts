import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";

import { PaymentError } from "../core/errors.js";
import { fromBase64Url } from "./base64url.js";
import { deriveKeyId, deriveSealKey, SEAL_VERSION } from "./seal.js";

export function openCredentials(blob: string, keys: Array<{ keyId: string; privateKey: string }>): unknown {
  for (const candidate of keys) {
    if (candidate.keyId !== deriveKeyId(x25519.getPublicKey(fromBase64Url(candidate.privateKey)))) {
      throw new TypeError("openCredentials: keyId does not match privateKey");
    }
  }

  const parts = blob.split(".");

  if (parts.length !== 5 || parts[0] !== SEAL_VERSION) throw new PaymentError("SEAL_INVALID");
  const [, keyId, ephemeralText, nonceText, ciphertextText] = parts as [string, string, string, string, string];

  const key = keys.find((candidate) => candidate.keyId === keyId);

  if (!key) throw new PaymentError("SEAL_KEY_UNKNOWN", { keyId });

  let plaintext: Uint8Array;

  try {
    const privateKey = fromBase64Url(key.privateKey);
    const ephemeralPublicKey = fromBase64Url(ephemeralText);
    const recipientPublicKey = x25519.getPublicKey(privateKey);
    const shared = x25519.getSharedSecret(privateKey, ephemeralPublicKey);
    const symmetricKey = deriveSealKey(shared, ephemeralPublicKey, recipientPublicKey);
    plaintext = xchacha20poly1305(
      symmetricKey,
      fromBase64Url(nonceText),
      utf8ToBytes(`${SEAL_VERSION}.${keyId}`),
    ).decrypt(fromBase64Url(ciphertextText));
  } catch (cause) {
    throw new PaymentError("SEAL_INVALID", { keyId }, { cause });
  }

  // No cause here: a V8 SyntaxError quotes the decrypted plaintext.
  try {
    return JSON.parse(new TextDecoder().decode(plaintext)) as unknown;
  } catch {
    throw new PaymentError("SEAL_INVALID", { keyId });
  }
}
