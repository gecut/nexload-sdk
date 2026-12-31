import { convertMoney, money, type Money, toE164Mobile } from "@nexload-sdk/persian";

import type { AdapterContext, ConnectionTestResult, InvoiceItem, ParsedCallback, TaskResult, VerifyResult } from "../../adapter/types.js";

import { defineAdapter } from "../../adapter/define.js";
import { snapppayDescriptor } from "../../adapter/snapppay-descriptor.js";
import { ageOf, type Fields, GatewayError, isFields, NoAnswerError, pick, referenceText, requestJson } from "./gateway.js";

/*
 * SnappPay's online credit purchase. Source: https://academy.snapppay.ir/self-cms/ (API 2.1), read 2026-12-31. The whole
 * report, with what SnappPay does not document, is in `docs/research/payment-gateways/2026-12-31/bnpl.md` of the
 * repository, appendix B.
 *
 * A payment is `PENDING` until the shop verifies it, `VERIFY` until the shop settles it, and `SETTLE` once it is done.
 * Money of a payment that is never verified goes back to the customer. The status is what counts: no error code decides
 * a payment here, because the current list of codes is not published.
 */

export type SnapppayAdapterOptions = {
  /** SnappPay wants a category for each item, and an invoice has none. Default `general`. */
  category?: string;
  /** Commission type of each item, from the contract. Default 100, SnappPay's value for a shop without separate categories. */
  commissionType?: number;
};

type SnapppayContext = AdapterContext<typeof snapppayDescriptor.credentials>;
type Transport = Pick<SnapppayContext, "credentials" | "fetch" | "signal">;
type PaymentStatus = "CANCEL" | "PENDING" | "REVERT" | "SETTLE" | "VERIFY";
type PaymentState = { status: string; amount?: number; providerData: Fields };
/** Why a call did not work. With `isUnknown` nobody knows whether SnappPay did it. */
type Refusal = { code: string; isUnknown: boolean };
type Answer = { response: Fields } | Refusal;
type Api = (method: "GET" | "POST", path: string, fields: Fields) => Promise<Answer>;

/** After this long nobody has to wait for a payment that was never verified: its money is back with the customer. */
const ABANDONED_MS = 24 * 60 * 60_000;
const MAX_TEXT_LENGTH = 500;
/** An amount that stage and production both accept: 100,000 toman. */
const TEST_AMOUNT = 1_000_000;

const KEPT_FIELDS = ["transactionId", "status", "amount"];

const codeOf = (status: number, body: Fields): string => {
  const errorCode = isFields(body.errorData) ? body.errorData.errorCode : undefined;

  return Number.isSafeInteger(errorCode) && (errorCode as number) >= 0 ? `SNAPPPAY_${String(errorCode)}` : `HTTP_${status}`;
};

/**
 * Opens a session: gets a token and returns the function that calls the API with it. SnappPay asks not to keep a token,
 * and one lives far longer than the few calls of an adapter call.
 */
async function connect({ credentials, ...transport }: Transport): Promise<Api> {
  const { baseUrl, clientId, clientSecret, username, password } = credentials;
  const base = baseUrl.replace(/\/+$/, "");
  const { status, body } = await requestJson(transport, {
    method: "POST",
    url: `${base}/api/online/v1/oauth/token`,
    headers: { Authorization: `Basic ${basicCredentials(clientId, clientSecret)}` },
    form: { grant_type: "password", scope: "online-merchant", username, password },
  });
  const token = body.access_token;

  // Any other status, such as 404 for a wrong base URL or 429, says nothing about the credentials.
  if (status === 400 || status === 401 || status === 403) throw new GatewayError("SNAPPPAY_LOGIN_REFUSED");
  if (status !== 200) throw new GatewayError(`HTTP_${status}`);
  if (typeof token !== "string" || token === "") throw new GatewayError("UNREADABLE_ANSWER");

  return async (method, path, fields) => {
    const query = method === "GET" ? `?${new URLSearchParams(Object.entries(fields).map(([key, value]) => [key, String(value)])).toString()}` : "";
    const answer = await requestJson(transport, {
      method,
      url: `${base}/api/online/${path}${query}`,
      headers: { Authorization: `Bearer ${token}` },
      ...(method === "POST" ? { json: fields } : {}),
    });
    const isSuccess = answer.status >= 200 && answer.status < 300 && answer.body.successful === true && isFields(answer.body.response);

    return isSuccess ? { response: answer.body.response as Fields } : { code: codeOf(answer.status, answer.body), isUnknown: answer.status >= 500 || answer.status === 408 || answer.status === 429 };
  };
}

/** `id:secret` in Base64. `btoa` takes only Latin-1, and a secret may hold any character. */
function basicCredentials(id: string, secret: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(`${id}:${secret}`)));
}

const isRefused = (answer: Answer): answer is Refusal => "code" in answer;

type Payment = {
  token: string;
  /** The current state. Throws when SnappPay gives none, or one of another payment. */
  read: () => Promise<PaymentState>;
  /**
   * Sends one step and returns why it did not work, if so. A connection that broke gives `NO_ANSWER`: SnappPay may have
   * done the step, and `read` tells.
   */
  send: (step: "cancel" | "settle" | "update" | "verify", fields?: Fields) => Promise<Refusal | undefined>;
};

const NO_ANSWER = "NO_ANSWER";

async function openPayment(ctx: SnapppayContext): Promise<Payment> {
  const token = ctx.attempt.providerRef?.paymentToken;

  if (typeof token !== "string" || token === "") throw new GatewayError("PAYMENT_TOKEN_MISSING");

  const api = await connect(ctx);

  return {
    token,
    async read() {
      const answer = await api("GET", "payment/v1/status", { paymentToken: token });

      if (isRefused(answer)) throw new GatewayError(answer.code);

      const { transactionId, status, amount } = answer.response;

      if (transactionId !== ctx.attempt.authority) throw new GatewayError("SNAPPPAY_TRANSACTION_MISMATCHED");
      if (typeof status !== "string") throw new GatewayError("UNREADABLE_ANSWER");

      return { status, ...(Number.isSafeInteger(amount) ? { amount: amount as number } : {}), providerData: answer.response };
    },
    async send(step, fields = {}) {
      try {
        const answer = await api("POST", `payment/v1/${step}`, { paymentToken: token, ...fields });

        return isRefused(answer) ? answer : undefined;
      } catch (error) {
        // Handled by the caller, which reads the status next. A timeout is not caught: no time is left for that.
        if (error instanceof NoAnswerError) return { code: NO_ANSWER, isUnknown: true };
        if (error instanceof GatewayError) return { code: error.code, isUnknown: true };
        throw error;
      }
    },
  };
}

const is = (state: PaymentState, ...statuses: PaymentStatus[]): boolean => (statuses as string[]).includes(state.status);

const inRial = (amount: Money): number => convertMoney(amount, "IRR").amount;

/**
 * Brings a payment to its end and says what it is. `verify` and `inquiry` are the same work: the worker goes on where a
 * callback stopped. Without a callback that said OK it never verifies, because SnappPay does not say what a verify does
 * to a payment that nobody has paid yet.
 */
async function confirm(ctx: SnapppayContext): Promise<VerifyResult> {
  const { attempt, callback, logger } = ctx;
  const hasReturnedOk = callback?.outcomeHint === "success" || attempt.providerRef?.returnedOk === true;
  const isAbandoned = ageOf(ctx) >= ABANDONED_MS;
  const payment = await openPayment(ctx);
  let state = await payment.read();
  const wasSettled = is(state, "SETTLE");

  /** Why the last step did not work. */
  let code: string | undefined;

  if (is(state, "PENDING") && hasReturnedOk && !isAbandoned) {
    code = (await payment.send("verify"))?.code;

    state = await payment.read();
    // The one repeat that SnappPay documents: no answer, and the payment is still not verified.
    if (code === NO_ANSWER && is(state, "PENDING")) {
      code = (await payment.send("verify"))?.code;
      state = await payment.read();
    }
    if (is(state, "PENDING")) return { status: "retryable", failureCode: code ?? "SNAPPPAY_NOT_VERIFIED", providerData: state.providerData };
  }
  if (is(state, "VERIFY")) {
    code = (await payment.send("settle"))?.code;
    state = await payment.read();
  }

  const { providerData } = state;
  const failureCode = `SNAPPPAY_STATUS_${state.status}`;

  switch (state.status as PaymentStatus) {
    case "SETTLE": {
      const expected = inRial(ctx.amount);

      if (state.amount === expected) {
        return { status: wasSettled ? "already-verified" : "paid", verifiedAmount: money(expected, "IRR"), refNumber: attempt.authority, providerData };
      }

      // Not reported as a wrong amount, on which the engine cancels the purchase: SnappPay does not document what this
      // amount is, so the difference may be ours. A person must look at it.
      logger.error(
        { event: "payment.provider.amount_mismatched", attemptId: attempt.id, expectedAmount: expected, reportedAmount: state.amount, outcome: "retry" },
        "SnappPay settled the purchase with another amount than ours; it is not recorded, check it in the SnappPay panel",
      );

      return { status: "retryable", failureCode: "SNAPPPAY_AMOUNT_MISMATCHED", providerData };
    }
    case "PENDING":
      // The customer is back without a payment. After an OK the verify may still be under way.
      if (isAbandoned || (callback?.outcomeHint === "failed" && !hasReturnedOk)) return { status: "failed", failureCode, providerData };

      return { status: "pending", failureCode, providerData };
    case "REVERT":
      return { status: "failed", failureCode, providerData };
    case "CANCEL":
      return { status: "cancelled", failureCode, providerData };
    default:
      // `VERIFY` when the settle did not work: the next inquiry settles again. Or a status that is not documented.
      return { status: "retryable", failureCode: is(state, "VERIFY") ? (code ?? failureCode) : "SNAPPPAY_STATUS_UNKNOWN", providerData };
  }
}

/** A stable positive 31-bit number of a text (FNV-1a). SnappPay's items have a number as id. */
function itemNumber(id: string): number {
  if (/^[1-9]\d{0,14}$/.test(id)) return Number(id);

  let hash = 0x811c9dc5;

  for (const byte of new TextEncoder().encode(id)) hash = Math.imul(hash ^ byte, 0x01000193);

  return hash >>> 1;
}

type Cart = { total: number; list: Fields[] };

function cartOf(items: readonly InvoiceItem[] | undefined, { category = "general", commissionType = 100 }: SnapppayAdapterOptions): Cart {
  if (!items || items.length === 0) throw new GatewayError("ITEMS_MISSING");

  const lines = items.map((item) => ({ id: itemNumber(item.id), name: item.title, category, count: item.quantity, amount: inRial(item.unitPrice), commissionType }));

  if (lines.some(({ count }) => !Number.isSafeInteger(count) || count < 1)) throw new GatewayError("ITEMS_INVALID");

  const total = lines.reduce((sum, line) => sum + line.count * line.amount, 0);

  return {
    total,
    list: [{ cartId: 1, totalAmount: total, shippingAmount: 0, taxAmount: 0, isShipmentIncluded: true, isTaxIncluded: true, cartItems: lines }],
  };
}

/** The part of a request that says what is bought for how much. Undefined when the amount is above the price of the items. */
function purchaseOf(amount: Money, cart: Cart): Fields | undefined {
  const discountAmount = cart.total - inRial(amount);

  if (discountAmount < 0) return undefined;

  return { amount: inRial(amount), discountAmount, externalSourceAmount: 0, paymentMethodTypeDto: "INSTALLMENT", cartList: cart.list };
}

/**
 * The end of a cancel or an update that did not simply work. The status tells whether SnappPay did it. While nobody knows
 * that, the answer is `pending`: the engine then asks again for as long as it takes. A counted failure would end the
 * refund and free its amount for another one, although the customer may have the money.
 */
async function finish(ctx: SnapppayContext, payment: Payment, { code, isUnknown }: Refusal, isDone: (state: PaymentState) => boolean): Promise<TaskResult> {
  let state: PaymentState;

  try {
    state = await payment.read();
  } catch (error) {
    // Handled: the next run reads the status first. A timeout is not caught.
    if (error instanceof GatewayError) return { status: "pending", failureCode: code };
    throw error;
  }

  if (isDone(state)) return { status: "succeeded", refNumber: ctx.attempt.authority, providerData: state.providerData };
  if (isUnknown) return { status: "pending", failureCode: code };
  // Refused, and not done. After a `pending` the engine counts no failures any more, so this one must be final.
  if (ctx.previous) return { status: "failed", failureCode: code, providerData: state.providerData };
  throw new GatewayError(code);
}

async function cancel(ctx: SnapppayContext): Promise<TaskResult> {
  const payment = await openPayment(ctx);
  const succeeded = ({ providerData }: PaymentState): TaskResult => ({ status: "succeeded", refNumber: ctx.attempt.authority, providerData });
  const before = await payment.read();

  if (is(before, "CANCEL", "REVERT")) return succeeded(before);
  // Only a settled purchase can be cancelled.
  if (!is(before, "SETTLE")) throw new GatewayError("SNAPPPAY_NOT_SETTLED");

  const refusal = await payment.send("cancel");

  return refusal ? finish(ctx, payment, refusal, (state) => is(state, "CANCEL", "REVERT")) : { status: "succeeded", refNumber: ctx.attempt.authority };
}

/** Lowers the purchase to `ctx.amount`, the new total. The request carries the total itself, so a repeat takes nothing twice. */
async function update(ctx: SnapppayContext, options: SnapppayAdapterOptions): Promise<TaskResult> {
  const purchase = purchaseOf(ctx.amount, cartOf(ctx.items, options));

  if (!purchase) return { status: "failed", failureCode: "ITEMS_SUM_MISMATCH" };

  const target = inRial(ctx.amount);
  const payment = await openPayment(ctx);
  const succeeded = ({ providerData }: PaymentState): TaskResult => ({ status: "succeeded", refNumber: ctx.attempt.authority, providerData });
  const before = await payment.read();

  if (is(before, "CANCEL", "REVERT")) {
    ctx.logger.error(
      { event: "payment.provider.purchase_cancelled", attemptId: ctx.attempt.id, outcome: "success" },
      "SnappPay has cancelled the whole purchase, so the customer got more back than this partial refund",
    );

    return succeeded(before);
  }
  if (!is(before, "SETTLE")) throw new GatewayError("SNAPPPAY_NOT_SETTLED");
  if (before.amount === target) return succeeded(before);
  if (before.amount !== undefined && before.amount < target) return { status: "failed", failureCode: "SNAPPPAY_AMOUNT_BELOW_TARGET", providerData: before.providerData };

  const refusal = await payment.send("update", purchase);

  return refusal ? finish(ctx, payment, refusal, (state) => is(state, "SETTLE") && state.amount === target) : { status: "succeeded", refNumber: ctx.attempt.authority };
}

const LOGIN_REFUSED_FA = "اسنپ‌پی ورود را نپذیرفت. clientId، clientSecret، username و password و ثبت IP سرور API در پنل اسنپ‌پی را بررسی کنید.";
const NO_ANSWER_FA = "اسنپ‌پی پاسخی نداد. baseUrl و ثبت IP سرور API در پنل اسنپ‌پی را بررسی کنید؛ اسنپ‌پی به IP ثبت‌نشده پاسخ نمی‌دهد.";
const BLOCKED_FA = "اسنپ‌پی ورود را پذیرفت، اما این پذیرنده مسدود است.";

async function testConnection(ctx: Transport): Promise<ConnectionTestResult> {
  let api: Api;

  try {
    api = await connect(ctx);
  } catch (error) {
    // Handled: these two say what the admin has to look at. Anything else is an unknown outcome.
    if (error instanceof NoAnswerError) return { status: "unknown", code: error.code, message: NO_ANSWER_FA };
    if (error instanceof GatewayError && error.code === "SNAPPPAY_LOGIN_REFUSED") return { status: "failed", code: error.code, message: LOGIN_REFUSED_FA };
    throw error;
  }

  // The login alone does not say that the merchant may sell.
  const answer = await api("GET", "offer/v1/eligible", { amount: TEST_AMOUNT });

  if (!isRefused(answer)) return { status: "ok" };

  return answer.code === "SNAPPPAY_1013" ? { status: "failed", code: answer.code, message: BLOCKED_FA } : { status: "unknown", code: answer.code };
}

const textOf = (value: unknown): string | undefined => (typeof value === "string" ? value.trim().slice(0, MAX_TEXT_LENGTH) || undefined : undefined);

export function snapppayAdapter(options: SnapppayAdapterOptions = {}) {
  return defineAdapter(snapppayDescriptor, {
    async eligibility(ctx) {
      // `request` needs it, so the customer would choose a method that cannot start.
      if (!toE164Mobile(ctx.customer?.mobile)) return { eligible: false, reason: "MOBILE_REQUIRED" };

      const api = await connect(ctx);
      const answer = await api("GET", "offer/v1/eligible", { amount: inRial(ctx.amount) });

      if (isRefused(answer)) throw new GatewayError(answer.code);

      const { eligible, title_message: titleMessage, description: descriptionText } = answer.response;
      const title = textOf(titleMessage);
      const description = textOf(descriptionText);

      return {
        eligible: eligible === true,
        ...(eligible === true ? {} : { reason: "PROVIDER_REFUSED" }),
        ...(title === undefined ? {} : { title }),
        ...(description === undefined ? {} : { description }),
      };
    },

    async request(ctx) {
      const mobile = toE164Mobile(ctx.customer?.mobile);

      if (!mobile) throw new GatewayError("MOBILE_REQUIRED");

      const purchase = purchaseOf(ctx.amount, cartOf(ctx.items, options));

      if (!purchase) throw new GatewayError("SURCHARGE_FORBIDDEN");

      // Not the attempt id: SnappPay refuses a short number and an id that it has seen before.
      const transactionId = `T${crypto.randomUUID().replaceAll("-", "")}`;
      const api = await connect(ctx);
      const answer = await api("POST", "payment/v1/token", { ...purchase, mobile, returnURL: ctx.callbackUrl, transactionId });

      if (isRefused(answer)) throw new GatewayError(answer.code);

      const paymentToken = referenceText(answer.response.paymentToken);
      const url = answer.response.paymentPageUrl;

      if (!paymentToken || typeof url !== "string" || !URL.canParse(url) || new URL(url).protocol !== "https:") throw new GatewayError("UNREADABLE_ANSWER");

      return { authority: transactionId, redirect: { method: "GET", url }, providerRef: { paymentToken, requestedAt: new Date().toISOString() } };
    },

    verify: confirm,
    inquiry: confirm,
    cancel,
    update: (ctx) => update(ctx, options),
    testConnection,

    async parseCallback(request): Promise<ParsedCallback> {
      // The document says POST. A GET with the same names costs nothing to read.
      const fields = request.method === "POST" ? await request.formData() : new URL(request.url).searchParams;
      const transactionId = fields.get("transactionId");
      const state = fields.get("state");

      if (typeof transactionId !== "string" || transactionId === "") throw new GatewayError("AUTHORITY_MISSING");

      // Kept with the attempt, so that the worker may verify when the call here fails.
      if (state === "OK") return { authority: transactionId, outcomeHint: "success", providerRef: { returnedOk: true } };

      return { authority: transactionId, outcomeHint: state === "FAILED" ? "failed" : "unknown" };
    },

    redact: (raw) => pick(raw, KEPT_FIELDS),
  });
}
