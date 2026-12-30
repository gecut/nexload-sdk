export type SmsErrorCode =
  | "INVALID_CREDENTIALS"
  | "SEAL_INVALID"
  | "SEAL_KEY_UNKNOWN"
  | "NO_ACTIVE_PROVIDER"
  | "PROVIDER_UNMAPPED"
  | "PROVIDER_ERROR"
  | "PROVIDER_TIMEOUT"
  | "INVALID_RECEPTOR"
  | "INVALID_TOKENS"
  | "TEMPLATE_UNKNOWN"
  | "MESSAGE_NOT_FOUND"
  | "INVALID_TRANSITION"
  | "PROVIDER_ACCOUNT"
  | "CLAIM_LIMIT"
  | "TEMPLATE_NOT_DEPLOYED"
  | "EXPIRED";

export const smsErrorMessagesFa: Record<SmsErrorCode, string> = {
  INVALID_CREDENTIALS: "اطلاعات اتصال به سرویس پیامک نامعتبر است.",
  SEAL_INVALID: "اطلاعات رمزنگاری‌شده سرویس پیامک معتبر نیست.",
  SEAL_KEY_UNKNOWN: "کلید رمزنگاری اطلاعات سرویس پیامک شناخته نشد.",
  NO_ACTIVE_PROVIDER: "هیچ سرویس پیامک فعالی تنظیم نشده است.",
  PROVIDER_UNMAPPED: "الگوی همه پیامک‌ها برای این سرویس پیامک تعریف نشده است.",
  PROVIDER_ERROR: "سرویس پیامک با خطا مواجه شد.",
  PROVIDER_TIMEOUT: "سرویس پیامک در زمان مقرر پاسخ نداد.",
  INVALID_RECEPTOR: "شماره گیرنده معتبر نیست.",
  INVALID_TOKENS: "مقادیر الگوی پیامک ناقص یا نامعتبر است.",
  TEMPLATE_UNKNOWN: "الگوی پیامک شناخته نشد.",
  MESSAGE_NOT_FOUND: "پیامک پیدا نشد.",
  INVALID_TRANSITION: "تغییر وضعیت درخواستی مجاز نیست.",
  PROVIDER_ACCOUNT: "حساب سرویس پیامک مشکل دارد (اعتبار، کلید یا نام کاربری).",
  CLAIM_LIMIT: "تعداد دفعات پردازش این پیامک از حد مجاز گذشت.",
  TEMPLATE_NOT_DEPLOYED: "الگوی این پیامک هنوز روی سرویس API مستقر نشده است.",
  EXPIRED: "پیامک منقضی شد و ارسال نشد.",
};

/**
 * Retry codes caused by the provider setup, not by the message: the account (credit, key, username), credentials, the seal
 * key, a missing template mapping or a template the API has not deployed yet. A retry with one of these is held: it waits with backoff but does not spend a try, so
 * the queue survives until an admin fixes the setup or switches provider.
 */
const HELD_RETRY_CODES: ReadonlySet<string> = new Set<SmsErrorCode>(["PROVIDER_ACCOUNT", "PROVIDER_UNMAPPED", "INVALID_CREDENTIALS", "SEAL_INVALID", "SEAL_KEY_UNKNOWN", "TEMPLATE_NOT_DEPLOYED"]);

/** True for a retry code that should not count toward `maxTries` (see `HELD_RETRY_CODES`). */
export function isHeldRetryCode(code: string): boolean {
  return HELD_RETRY_CODES.has(code);
}

/** Shared by every copy of the package, unlike the class itself. */
const BRAND = Symbol.for("@nexload-sdk/sms/SmsError");

/**
 * Brand check for an SMS error: an `Error` carrying the registry brand and a known `code`. Two
 * installed copies hold two SmsError classes; a plain prototype check would miss an error of the
 * other copy, and a name check would accept foreign errors and miss a subclass with its own name.
 */
function looksLikeSmsError(value: unknown): boolean {
  if (!(value instanceof Error) || (value as { [BRAND]?: unknown })[BRAND] !== true) return false;

  const code = (value as { code?: unknown }).code;

  return typeof code === "string" && Object.hasOwn(smsErrorMessagesFa, code);
}

export class SmsError extends Error {
  /** `instanceof SmsError` holds for an error of a second copy too (see `isSmsError`). A subclass accepts only its own errors. */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return this === SmsError ? looksLikeSmsError(value) : super[Symbol.hasInstance](value);
  }

  readonly code: SmsErrorCode;
  readonly messageFa: string;
  readonly details?: Record<string, unknown>;

  constructor(code: SmsErrorCode, details?: Record<string, unknown>, options?: { cause?: unknown }) {
    super(code, options);
    this.name = "SmsError";
    this.code = code;
    this.messageFa = smsErrorMessagesFa[code];
    if (details !== undefined) this.details = details;
    Object.defineProperty(this, BRAND, { value: true });
  }
}

export function isSmsError(value: unknown): value is SmsError {
  return looksLikeSmsError(value);
}

/** True for a string that is one of the package's error codes (a provider's own failure code is not). */
export function isSmsErrorCode(value: unknown): value is SmsErrorCode {
  return typeof value === "string" && Object.hasOwn(smsErrorMessagesFa, value);
}
