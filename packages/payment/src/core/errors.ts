export type PaymentErrorCode =
  | "INVOICE_NOT_OPEN"
  | "INVOICE_EXPIRED"
  | "METHOD_UNAVAILABLE"
  | "PRICE_CHANGED"
  | "IDEMPOTENCY_CONFLICT"
  | "REVIEW_PENDING"
  | "VERIFICATION_IN_PROGRESS"
  | "NOT_OWNER"
  | "ATTEMPT_NOT_FOUND"
  | "INVALID_TRANSITION"
  | "AMOUNT_MISMATCH"
  | "GATEWAY_TIMEOUT"
  | "GATEWAY_ERROR"
  | "CMS_TIMEOUT"
  | "VERIFY_WINDOW_MISSED"
  | "INVALID_CREDENTIALS"
  | "TEST_CREDENTIALS_IN_LIVE"
  | "SEAL_KEY_UNKNOWN"
  | "SEAL_INVALID"
  | "REFUND_EXCEEDS_PAID"
  | "REFUND_NOT_SUPPORTED"
  | "REFUND_IN_PROGRESS"
  | "DELIVERY_NOT_PENDING"
  | "ITEMS_SUM_MISMATCH";

export const paymentErrorMessagesFa: Record<PaymentErrorCode, string> = {
  INVOICE_NOT_OPEN: "این فاکتور دیگر برای پرداخت باز نیست.",
  INVOICE_EXPIRED: "مهلت پرداخت این فاکتور به پایان رسیده است.",
  METHOD_UNAVAILABLE: "روش پرداخت انتخاب‌شده در دسترس نیست.",
  PRICE_CHANGED: "مبلغ قابل پرداخت تغییر کرده است. لطفاً دوباره بررسی کنید.",
  IDEMPOTENCY_CONFLICT: "این درخواست با درخواست قبلی هم‌کلید است اما مشخصات متفاوتی دارد.",
  REVIEW_PENDING: "پرداخت شما در انتظار بررسی است.",
  VERIFICATION_IN_PROGRESS: "پرداخت دیگری برای این فاکتور در حال تأیید است. لطفاً کمی بعد دوباره بررسی کنید.",
  NOT_OWNER: "شما به این فاکتور دسترسی ندارید.",
  ATTEMPT_NOT_FOUND: "تلاش پرداخت پیدا نشد.",
  INVALID_TRANSITION: "تغییر وضعیت درخواستی مجاز نیست.",
  AMOUNT_MISMATCH: "مبلغ تأییدشده با مبلغ فاکتور مطابقت ندارد.",
  GATEWAY_TIMEOUT: "درگاه پرداخت در زمان مقرر پاسخ نداد.",
  GATEWAY_ERROR: "درگاه پرداخت با خطا مواجه شد.",
  CMS_TIMEOUT: "پاسخ سرور به‌موقع دریافت نشد. لطفاً وضعیت پرداخت را دوباره بررسی کنید.",
  VERIFY_WINDOW_MISSED: "مهلت تأیید تراکنش نزد درگاه به پایان رسیده است.",
  INVALID_CREDENTIALS: "اطلاعات اتصال به درگاه نامعتبر است.",
  TEST_CREDENTIALS_IN_LIVE: "اطلاعات آزمایشی در حالت واقعی مجاز نیست.",
  SEAL_KEY_UNKNOWN: "کلید رمزنگاری اطلاعات درگاه شناخته نشد.",
  SEAL_INVALID: "اطلاعات رمزنگاری‌شده درگاه معتبر نیست.",
  REFUND_EXCEEDS_PAID: "مبلغ بازگشت وجه بیشتر از مبلغ پرداخت‌شده است.",
  REFUND_NOT_SUPPORTED: "این روش پرداخت بازگشت وجه از طریق درگاه را پشتیبانی نمی‌کند.",
  REFUND_IN_PROGRESS: "بازگشت وجه دیگری از طریق درگاه برای این فاکتور در حال انجام است.",
  DELIVERY_NOT_PENDING: "این فاکتور در انتظار تحویل نیست.",
  ITEMS_SUM_MISMATCH: "جمع اقلام فاکتور با مبلغ کل مطابقت ندارد.",
};

/**
 * Duck type for a payment error: an `Error` named `PaymentError` whose `code` is a known code.
 * Entry points are bundled separately, so each holds its own PaymentError class; a plain prototype
 * check would miss an error thrown by another entry.
 */
function looksLikePaymentError(value: unknown): boolean {
  if (!(value instanceof Error) || value.name !== "PaymentError") return false;

  const code = (value as { code?: unknown }).code;

  return typeof code === "string" && Object.hasOwn(paymentErrorMessagesFa, code);
}

export class PaymentError extends Error {
  /** `instanceof PaymentError` holds across entry points too (see `isPaymentError`). A subclass accepts only its own errors. */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return this === PaymentError ? looksLikePaymentError(value) : super[Symbol.hasInstance](value);
  }

  readonly code: PaymentErrorCode;
  readonly messageFa: string;
  readonly details?: Record<string, unknown>;

  constructor(code: PaymentErrorCode, details?: Record<string, unknown>, options?: { cause?: unknown }) {
    super(code, options);
    this.name = "PaymentError";
    this.code = code;
    this.messageFa = paymentErrorMessagesFa[code];
    if (details !== undefined) this.details = details;
  }
}

export function isPaymentError(value: unknown): value is PaymentError {
  return looksLikePaymentError(value);
}
