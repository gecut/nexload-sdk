import { decodeProtectedHeader } from "jose";

export const SEAL_ALG = "ECDH-ES";
export const SEAL_ENC = "A256GCM";

const MAX_PURPOSE_LENGTH = 128;

export type SealHeader = { kid: string; purpose: string };

/**
 * The `kid` and `purpose` of a token shaped like one this package seals: JWE compact with five
 * parts, an empty encrypted-key part (direct `ECDH-ES`), `alg` `ECDH-ES`, `enc` `A256GCM` and string
 * `kid` and `purpose`. `undefined` for anything else. Reads the header only; it cannot tell whether
 * the token opens.
 */
export function readSealHeader(token: unknown): SealHeader | undefined {
  if (typeof token !== "string") return undefined;

  const parts = token.split(".");

  if (parts.length !== 5 || parts[1] !== "" || parts.some((part, index) => index !== 1 && part === "")) return undefined;

  let header: Record<string, unknown>;

  try {
    header = decodeProtectedHeader(token) as Record<string, unknown>;
  } catch {
    // Not a decodable header: the caller treats the token as not sealed.
    return undefined;
  }

  const { alg, enc, kid, purpose } = header;

  if (alg !== SEAL_ALG || enc !== SEAL_ENC || typeof kid !== "string" || typeof purpose !== "string") return undefined;

  return { kid, purpose };
}

/** The purpose, or a `TypeError` naming `owner` when it is not a non-empty string of at most 128 characters. */
export function assertPurpose(purpose: unknown, owner: string): string {
  if (typeof purpose !== "string" || purpose.trim() === "" || purpose.length > MAX_PURPOSE_LENGTH) {
    throw new TypeError(`${owner}: purpose must be a non-empty string of at most ${MAX_PURPOSE_LENGTH} characters`);
  }

  return purpose;
}
