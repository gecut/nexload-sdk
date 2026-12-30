export const sealErrorCodes = ["SEAL_INVALID", "SEAL_KEY_INVALID", "SEAL_KEY_UNKNOWN", "SEAL_PURPOSE_MISMATCH"] as const;

export type SealErrorCode = (typeof sealErrorCodes)[number];

/** Fixed texts: an error never carries plaintext, a token, key material or an input value. */
const MESSAGES: Record<SealErrorCode, string> = {
  SEAL_INVALID: "The sealed value is malformed, was tampered with, or does not hold a JSON value.",
  SEAL_KEY_INVALID: "A seal key is malformed, is not an X25519 key, is duplicated, or does not match its expected key id.",
  SEAL_KEY_UNKNOWN: "The sealed value names a key id this opener does not hold.",
  SEAL_PURPOSE_MISMATCH: "The sealed value was sealed for another purpose.",
};

/** Shared across separately bundled entry points (and package copies), unlike the class itself. */
const BRAND = Symbol.for("@nexload-sdk/seal/SealError");

/**
 * Brand check for a seal error: an `Error` carrying the registry brand and a known `code`. Entry
 * points are bundled separately, so each holds its own SealError class; a plain prototype check would
 * miss an error thrown by another entry, and a name check would accept foreign errors.
 */
function looksLikeSealError(value: unknown): boolean {
  if (!(value instanceof Error) || (value as { [BRAND]?: unknown })[BRAND] !== true) return false;

  const code = (value as { code?: unknown }).code;

  return typeof code === "string" && Object.hasOwn(MESSAGES, code);
}

export class SealError extends Error {
  /** `instanceof SealError` holds across entry points too (see `isSealError`). A subclass accepts only its own errors. */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return this === SealError ? looksLikeSealError(value) : super[Symbol.hasInstance](value);
  }

  readonly code: SealErrorCode;

  constructor(code: SealErrorCode, options?: { cause?: unknown }) {
    super(MESSAGES[code], options);
    this.name = "SealError";
    this.code = code;
    Object.defineProperty(this, BRAND, { value: true });
  }
}

export function isSealError(value: unknown): value is SealError {
  return looksLikeSealError(value);
}
