import { CompactEncrypt, importSPKI } from "jose";

import { SealError } from "../core/errors.js";
import { assertPurpose, readSealHeader, SEAL_ALG, SEAL_ENC } from "../core/format.js";
import { keyIdOf } from "../core/key-id.js";
import { readPem } from "../core/pem.js";

export type SealerOptions = {
  /** SPKI PEM of the project's X25519 public key. Literal `\n` sequences are read as newlines. */
  publicKey: string;
  /** Binds every token to one consumer, for example `nexload:sms`. */
  purpose: string;
};

export type Sealer = {
  readonly purpose: string;
  /** RFC 7638 thumbprint of the public key; the `kid` of every token this sealer makes. */
  keyId(): Promise<string>;
  /** Seals any JSON value into a JWE compact string. */
  seal(value: unknown): Promise<string>;
  /** Header-only check that `token` was sealed by this key for this purpose. Cannot tell whether it opens. */
  isSealed(token: unknown): Promise<boolean>;
};

type PublicKey = { key: CryptoKey; kid: string };

async function importPublicKey(pem: string): Promise<PublicKey> {
  try {
    // Public keys are exportable anyway; `extractable` makes that explicit for the thumbprint.
    const key = await importSPKI(pem, SEAL_ALG, { extractable: true });

    return { key, kid: await keyIdOf(key) };
  } catch (cause) {
    if (cause instanceof SealError) throw cause;
    throw new SealError("SEAL_KEY_INVALID", { cause });
  }
}

function toJson(value: unknown): string {
  let json: string | undefined;

  try {
    // Typed as `string` by lib.d.ts, but `undefined` for functions, symbols and `undefined`.
    json = JSON.stringify(value) as string | undefined;
  } catch {
    // No cause: the value is the caller's secret.
    throw new SealError("SEAL_INVALID");
  }

  if (json === undefined) throw new SealError("SEAL_INVALID");

  return json;
}

/**
 * Sealing side of the capability split: holds only the public key, so it can run in CMS and in the
 * browser. Key import happens on first use and is memoized; a key that fails to import makes every
 * call reject with `SEAL_KEY_INVALID`.
 */
export function createSealer(options: SealerOptions): Sealer {
  const purpose = assertPurpose(options.purpose, "createSealer");
  const pem = readPem(options.publicKey, "public");
  let imported: Promise<PublicKey> | undefined;
  const load = () => (imported ??= importPublicKey(pem));

  return {
    purpose,
    async keyId() {
      return (await load()).kid;
    },
    async seal(value) {
      const { key, kid } = await load();
      const plaintext = new TextEncoder().encode(toJson(value));

      return new CompactEncrypt(plaintext).setProtectedHeader({ alg: SEAL_ALG, enc: SEAL_ENC, kid, purpose }).encrypt(key);
    },
    async isSealed(token) {
      const header = readSealHeader(token);

      if (!header || header.purpose !== purpose) return false;

      return header.kid === (await load()).kid;
    },
  };
}
