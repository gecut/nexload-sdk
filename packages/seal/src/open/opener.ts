import { compactDecrypt, importPKCS8 } from "jose";

import { SealError } from "../core/errors.js";
import { assertPurpose, readSealHeader, SEAL_ALG, SEAL_ENC } from "../core/format.js";
import { keyIdOf } from "../core/key-id.js";
import { readPem } from "../core/pem.js";
import { createTtlCache } from "./cache.js";

/** A PKCS#8 PEM private key, or one pinned to its expected `kid` (RFC 7638 thumbprint). */
export type PrivateKeyInput = string | { pem: string; kid: string };

export type OpenerOptions = {
  /** Current key first; older keys stay until nothing sealed with them is left. */
  privateKeys: readonly PrivateKeyInput[];
  /** Must equal the sealer's purpose. */
  purpose: string;
  /** How long opened values stay in memory, keyed by token. Default 5 minutes; 0 disables the cache. */
  cacheTtlMs?: number;
};

export type Opener = {
  readonly purpose: string;
  /** The `kid` of every configured key, in `privateKeys` order. */
  keyIds(): Promise<string[]>;
  /** Opens a token sealed for this purpose. The value is unvalidated JSON; parse it with your schema. */
  open(token: unknown): Promise<unknown>;
};

const DEFAULT_CACHE_TTL_MS = 5 * 60_000;

type KeyInput = { pem: string; kid?: string };

function readKeyInput(input: unknown): KeyInput {
  if (typeof input === "string") return { pem: readPem(input, "private") };
  if (typeof input === "object" && input !== null) {
    const { pem, kid } = input as { pem?: unknown; kid?: unknown };

    if (typeof kid !== "string" || kid === "") throw new SealError("SEAL_KEY_INVALID");

    return { pem: readPem(pem, "private"), kid };
  }

  throw new SealError("SEAL_KEY_INVALID");
}

async function importOne(input: KeyInput): Promise<{ kid: string; key: CryptoKey }> {
  try {
    // Extractable only long enough to derive the kid; decryption uses a non-extractable copy.
    const kid = await keyIdOf(await importPKCS8(input.pem, SEAL_ALG, { extractable: true }));

    if (input.kid !== undefined && input.kid !== kid) throw new SealError("SEAL_KEY_INVALID");

    return { kid, key: await importPKCS8(input.pem, SEAL_ALG) };
  } catch (cause) {
    if (cause instanceof SealError) throw cause;
    throw new SealError("SEAL_KEY_INVALID", { cause });
  }
}

async function importKeys(inputs: readonly KeyInput[]): Promise<Map<string, CryptoKey>> {
  const imported = await Promise.all(inputs.map((input) => importOne(input)));
  const keys = new Map<string, CryptoKey>();

  for (const { kid, key } of imported) {
    if (keys.has(kid)) throw new SealError("SEAL_KEY_INVALID");
    keys.set(kid, key);
  }

  return keys;
}

async function decrypt(token: string, key: CryptoKey): Promise<string> {
  let plaintext: Uint8Array;

  try {
    ({ plaintext } = await compactDecrypt(token, key, { keyManagementAlgorithms: [SEAL_ALG], contentEncryptionAlgorithms: [SEAL_ENC] }));
  } catch (cause) {
    throw new SealError("SEAL_INVALID", { cause });
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
  } catch {
    // No cause: the bytes are the secret.
    throw new SealError("SEAL_INVALID");
  }
}

function parseJson(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    // No cause: a V8 SyntaxError quotes the decrypted text.
    throw new SealError("SEAL_INVALID");
  }
}

/**
 * Opening side of the capability split (API only). Picks the key by the token's `kid`, refuses a
 * token sealed for another purpose before decrypting, and caches opened values in memory.
 */
export function createOpener(options: OpenerOptions): Opener {
  const purpose = assertPurpose(options.purpose, "createOpener");

  if (!Array.isArray(options.privateKeys) || options.privateKeys.length === 0) {
    throw new TypeError("createOpener: privateKeys must hold at least one PKCS#8 PEM private key");
  }

  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;

  if (typeof cacheTtlMs !== "number" || !Number.isFinite(cacheTtlMs) || cacheTtlMs < 0) {
    throw new TypeError("createOpener: cacheTtlMs must be a finite number >= 0");
  }

  const inputs = options.privateKeys.map((input) => readKeyInput(input));

  if (new Set(inputs.map((input) => input.pem)).size !== inputs.length) throw new SealError("SEAL_KEY_INVALID");

  const cache = createTtlCache(cacheTtlMs);
  let loaded: Promise<Map<string, CryptoKey>> | undefined;
  const load = () => (loaded ??= importKeys(inputs));

  return {
    purpose,
    async keyIds() {
      return [...(await load()).keys()];
    },
    async open(token) {
      const header = readSealHeader(token);

      if (!header) throw new SealError("SEAL_INVALID");
      if (header.purpose !== purpose) throw new SealError("SEAL_PURPOSE_MISMATCH");

      const key = (await load()).get(header.kid);

      if (!key) throw new SealError("SEAL_KEY_UNKNOWN");

      const text = token as string;
      const cached = cache.get(text);

      if (cached !== undefined) return parseJson(cached);

      const json = await decrypt(text, key);
      const value = parseJson(json);

      cache.set(text, json);

      return value;
    },
  };
}
