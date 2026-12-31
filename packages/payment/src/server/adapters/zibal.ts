import { convertMoney, money, normalizeIranMobile } from "@nexload-sdk/persian";

import type { AdapterContext, ConnectionTestResult, ParsedCallback, VerifyResult } from "../../adapter/types.js";

import { defineAdapter } from "../../adapter/define.js";
import { zibalDescriptor } from "../../adapter/zibal-descriptor.js";
import { ageOf, type Fields, GatewayError, maskedCard, pick, referenceText, requestJson } from "./gateway.js";

/**
 * Zibal's card gateway, ordinary flow (`/v1/request`, `/start`, `/v1/verify`, `/v1/inquiry`).
 * Source: https://help.zibal.ir/IPG/API, read 2026-12-30. The whole report, with what Zibal does not document, is in
 * `docs/research/payment-gateways/2026-12-31/zibal.md` of the repository.
 */
const GATEWAY_URL = "https://gateway.zibal.ir";

type ZibalContext = Pick<AdapterContext<typeof zibalDescriptor.credentials>, "credentials" | "fetch" | "signal">;
type AttemptContext = AdapterContext<typeof zibalDescriptor.credentials>;
type ZibalAnswer = Fields & { result: number };

/** `result` of each call. */
const RESULT_OK = 100;
const RESULT_ALREADY_VERIFIED = 201;
const RESULT_NOT_PAID = 202;

/** `status` of a payment. */
const STATUS_WAITING = -1;
const STATUS_VERIFIED = 1;
const STATUS_PAID = 2;
const STATUS_CANCELLED = 3;
const STATUS_SWITCH_ERROR = 11;
const STATUS_REVERSED = 18;
/** The bank refused the payment: card, balance, password, a limit, the issuer or the acceptor. */
const DECLINED = new Set([4, 5, 6, 7, 8, 9, 10, 12, 21]);

const HOUR_MS = 60 * 60_000;
/**
 * How long the payment page may still work. Zibal documents neither that nor what happens to money that nobody verified,
 * so until then "not paid" and "refused" are no end unless the customer is back. It is far above the life of any page, and
 * far enough below 24 hours that the engine does not report each abandoned payment as unresolved.
 */
const SESSION_MS = 12 * HOUR_MS;
/** Nobody has paid for this long, and the engine still asks: the customer came back once without a result. */
const ABANDONED_MS = 24 * HOUR_MS;
/** Banks give the money of a broken payment back within 72 hours. */
const SWITCH_ERROR_MS = 72 * HOUR_MS;

const KEPT_FIELDS = ["result", "status", "amount", "orderId", "trackId", "refNumber", "paidAt", "verifiedAt", "createdAt", "wage"];

async function call({ credentials, ...transport }: ZibalContext, path: "inquiry" | "request" | "verify", fields: Fields): Promise<ZibalAnswer> {
  const { status, body } = await requestJson(transport, { method: "POST", url: `${GATEWAY_URL}/v1/${path}`, json: { merchant: credentials.merchant, ...fields } });

  if (status >= 500) throw new GatewayError(`HTTP_${status}`);
  if (!Number.isSafeInteger(body.result)) throw new GatewayError("UNREADABLE_ANSWER");

  return body as ZibalAnswer;
}

const resultError = ({ result }: ZibalAnswer) => new GatewayError(`ZIBAL_RESULT_${String(result).replace("-", "MINUS_")}`);

function trackIdOf({ attempt }: AttemptContext): number {
  const trackId = /^\d+$/.test(attempt.authority ?? "") ? Number(attempt.authority) : Number.NaN;

  if (!Number.isSafeInteger(trackId)) throw new GatewayError("TRACK_ID_INVALID");

  return trackId;
}

const isAmount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** A payment that Zibal holds as paid and verified. The engine compares the amount. */
function success({ attempt, logger }: AttemptContext, answer: ZibalAnswer, status: "already-verified" | "paid"): VerifyResult {
  const orderId = referenceText(answer.orderId);

  // The track id is ours, so another order id means that something is badly wrong. A person must look at it.
  if (orderId !== undefined && orderId !== attempt.id) {
    logger.error({ event: "payment.provider.order_mismatched", attemptId: attempt.id, outcome: "failure" }, "Zibal names another order for this payment; it is not recorded");

    return { status: "retryable", failureCode: "ZIBAL_ORDER_MISMATCHED", providerData: answer };
  }
  if (!isAmount(answer.amount)) return { status: "retryable", failureCode: "ZIBAL_AMOUNT_MISSING", providerData: answer };

  const refNumber = referenceText(answer.refNumber);
  const cardMasked = maskedCard(answer.cardNumber);

  return {
    status,
    verifiedAmount: money(answer.amount, "IRR"),
    ...(refNumber === undefined ? {} : { refNumber }),
    ...(cardMasked === undefined ? {} : { cardMasked }),
    providerData: answer,
  };
}

/** Verifies the payment. Undefined when the answer decides nothing alone, so the inquiry has the word. */
async function verified(ctx: AttemptContext, trackId: number): Promise<VerifyResult | undefined> {
  const answer = await call(ctx, "verify", { trackId });

  if (answer.result === RESULT_OK && answer.status === STATUS_VERIFIED && isAmount(answer.amount)) return success(ctx, answer, "paid");
  // Any other result is about the merchant, the server or the track id. The customer may have paid.
  if (answer.result !== RESULT_OK && answer.result !== RESULT_ALREADY_VERIFIED && answer.result !== RESULT_NOT_PAID) throw resultError(answer);

  return undefined;
}

async function inquire(ctx: AttemptContext, trackId: number): Promise<ZibalAnswer> {
  const answer = await call(ctx, "inquiry", { trackId });

  if (answer.result !== RESULT_OK) throw resultError(answer);

  return answer;
}

/** What the status of an inquiry means for the attempt. */
function fromStatus(ctx: AttemptContext, answer: ZibalAnswer): VerifyResult {
  const { status } = answer;
  const age = ageOf(ctx);
  const failureCode = `ZIBAL_STATUS_${String(status).replace("-", "MINUS_")}`;
  const providerData = answer;

  if (status === STATUS_VERIFIED) return success(ctx, answer, "already-verified");
  // On `pending` the engine ends an attempt that nobody came back from. `failed` is for one whose customer did.
  if (status === STATUS_WAITING) return { status: age < SESSION_MS ? "retryable" : age < ABANDONED_MS ? "pending" : "failed", failureCode, providerData };
  if (status === STATUS_REVERSED) return { status: "failed", failureCode, providerData };
  if (status === STATUS_SWITCH_ERROR) return { status: age >= SWITCH_ERROR_MS ? "failed" : "retryable", failureCode, providerData };

  if (status === STATUS_CANCELLED || DECLINED.has(status as number)) {
    const isOver = ctx.callback !== undefined || age >= SESSION_MS;

    return { status: isOver ? (status === STATUS_CANCELLED ? "cancelled" : "failed") : "retryable", failureCode, providerData };
  }

  // Paid but the verify was refused, refunded, an internal error, or a status that is not documented.
  return { status: "retryable", failureCode, providerData };
}

/** What the admin reads about a refused connection test. */
const REFUSALS_FA: Readonly<Record<number, string>> = {
  102: "زیبال این merchant را پیدا نکرد. کد درگاه را بررسی کنید.",
  103: "درگاه زیبال غیرفعال است یا قرارداد آن امضا نشده است.",
  104: "زیبال این merchant را نامعتبر می‌داند.",
  106: "دامنهٔ آدرس بازگشت با دامنهٔ ثبت‌شده برای درگاه زیبال نمی‌خواند.",
  112: "موجودی کیف پول کارمزد زیبال کافی نیست.",
  115: "IP سرور API در پنل زیبال ثبت نشده است.",
};
/** An amount above Zibal's minimum of 1,000 IRR, whose exact limit its documents disagree about. */
const TEST_AMOUNT = 10_000;

export const zibalAdapter = defineAdapter(zibalDescriptor, {
  async request(ctx) {
    const mobile = normalizeIranMobile(ctx.customer?.mobile);
    const ref = ctx.invoice?.ref;
    const answer = await call(ctx, "request", {
      amount: convertMoney(ctx.amount, "IRR").amount,
      callbackUrl: ctx.callbackUrl,
      orderId: ctx.attempt.id,
      ...(ref ? { description: `${ref.type} ${ref.id}`.slice(0, 255) } : {}),
      ...(mobile ? { mobile } : {}),
    });

    if (answer.result !== RESULT_OK) throw resultError(answer);
    // Beyond the safe integers `JSON.parse` has changed the number: every later call would ask about another payment.
    if (!Number.isSafeInteger(answer.trackId)) throw new GatewayError("TRACK_ID_INVALID");

    const authority = String(answer.trackId);

    return { authority, redirect: { method: "GET", url: `${GATEWAY_URL}/start/${authority}` }, providerRef: { requestedAt: new Date().toISOString() } };
  },

  async verify(ctx) {
    const trackId = trackIdOf(ctx);

    return (await verified(ctx, trackId)) ?? fromStatus(ctx, await inquire(ctx, trackId));
  },

  async inquiry(ctx) {
    const trackId = trackIdOf(ctx);
    const answer = await inquire(ctx, trackId);

    if (answer.status !== STATUS_PAID) return fromStatus(ctx, answer);

    // Paid, and the callback never came or its verify was lost.
    return (await verified(ctx, trackId)) ?? fromStatus(ctx, await inquire(ctx, trackId));
  },

  /**
   * Zibal has no call that only checks a merchant. This makes a payment session that nobody gets the address of, so
   * nobody can pay it: it checks the merchant, the IP of the server and the domain of the callback at once.
   */
  async testConnection(ctx): Promise<ConnectionTestResult> {
    const { result } = await call(ctx, "request", { amount: TEST_AMOUNT, callbackUrl: ctx.callbackUrl, orderId: "connection-test", description: "connection test" });

    if (result === RESULT_OK) return { status: "ok" };

    const { code } = resultError({ result });
    const message = REFUSALS_FA[result];

    return message === undefined ? { status: "unknown", code } : { status: "failed", code, message };
  },

  async parseCallback(request): Promise<ParsedCallback> {
    const params = new URL(request.url).searchParams;
    const trackId = params.get("trackId");

    if (!trackId) throw new GatewayError("AUTHORITY_MISSING");

    const isSuccess = params.get("success") === "1";
    const isCancelled = params.get("status") === String(STATUS_CANCELLED);

    // Zibal does not sign the callback, so this is a hint only. `verify` asks Zibal in each case.
    return { authority: trackId, outcomeHint: isSuccess ? "success" : isCancelled ? "cancelled" : params.has("success") ? "failed" : "unknown" };
  },

  redact: (raw) => pick(raw, KEPT_FIELDS),
});
