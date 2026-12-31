import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { zibalDescriptor } from "../../dist/index.js";
import { zibalAdapter } from "../../dist/server/adapters/index.js";
import { runAdapterContract } from "../../dist/testing/index.js";

const BASE = "https://gateway.zibal.ir/v1";
const HOUR = 3_600_000;
const credentials = { merchant: "merchant-secret-1" };
const amount = { amount: 160_000, unit: "IRR" };
const TRACK_ID = 15966442233311;

const exchange = (path, body, status = 200) => ({ method: "POST", url: `${BASE}/${path}`, response: { status, body } });
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const attempt = (ageMs = 0) => ({ id: "42", authority: String(TRACK_ID), providerRef: { requestedAt: ago(ageMs) } });
const paidBody = { result: 100, status: 1, amount: 160_000, orderId: "42", refNumber: 12312, cardNumber: "62741****44", paidAt: "2026-03-25T23:43:01.053000", message: "success" };
const callback = { authority: String(TRACK_ID), outcomeHint: "success" };
const report = (status, fields = {}) => ({ ...paidBody, status, ...fields });

const verify = (name, http, expect, ctx = {}) => ({ name, call: "verify", ctx: { attempt: attempt(), amount, callback, ...ctx }, http, ...expect });
const inquiry = (name, http, expect, ageMs = 0, ctx = {}) => ({ name, call: "inquiry", ctx: { attempt: attempt(ageMs), amount, ...ctx }, http, ...expect });
const is = (status, more = {}) => ({ expect: { status, ...more } });
const declined = [4, 5, 6, 7, 8, 9, 10, 12, 21];

runAdapterContract(test, {
  adapter: zibalAdapter,
  credentials,
  fixtures: [
    {
      name: "request gives the start page",
      call: "request",
      ctx: { amount },
      http: [exchange("request", { trackId: TRACK_ID, result: 100, message: "success" })],
      expect: { authority: String(TRACK_ID), "redirect.method": "GET", "redirect.url": `https://gateway.zibal.ir/start/${TRACK_ID}` },
    },
    ...[102, 103, 104, 105, 106, 112, 113, 115, 999].map((result) => ({
      name: `request refused with ${result}`,
      call: "request",
      ctx: { amount },
      http: [exchange("request", { result, message: "x" })],
      expectError: { code: `ZIBAL_RESULT_${result}` },
    })),
    { name: "request without a usable track id", call: "request", ctx: { amount }, http: [exchange("request", { result: 100 })], expectError: { code: "TRACK_ID_INVALID" } },
    { name: "request with a track id that lost digits", call: "request", ctx: { amount }, http: [exchange("request", '{"result":100,"trackId":92233720368547758}')], expectError: { code: "TRACK_ID_INVALID" } },
    { name: "request answered by an error page", call: "request", ctx: { amount }, http: [exchange("request", "<html>merchant-secret-1</html>", 502)], expectError: { code: "HTTP_502" } },
    { name: "request answered with 500 and JSON", call: "request", ctx: { amount }, http: [exchange("request", { result: 100, trackId: 1 }, 500)], expectError: { code: "HTTP_500" } },

    verify("verify of a paid payment", [exchange("verify", paidBody)], is("paid", { verifiedAmount: { amount: 160_000, unit: "IRR" }, refNumber: "12312", cardMasked: "62741****44" })),
    verify("verify hands on another amount", [exchange("verify", { ...paidBody, amount: 1_600 })], is("paid", { verifiedAmount: { amount: 1_600, unit: "IRR" } })),
    verify("verify of an IRT invoice answers in rial", [exchange("verify", paidBody)], is("paid", { verifiedAmount: { amount: 160_000, unit: "IRR" } }), { amount: { amount: 16_000, unit: "IRT" } }),
    verify("a second verify asks for the report", [exchange("verify", { result: 201 }), exchange("inquiry", report(1))], is("already-verified", { verifiedAmount: { amount: 160_000, unit: "IRR" }, refNumber: "12312" })),
    verify("a verify without an amount asks for the report", [exchange("verify", { ...paidBody, amount: undefined }), exchange("inquiry", report(1))], is("already-verified")),
    verify("a report without an amount is no success", [exchange("verify", { result: 201 }), exchange("inquiry", report(1, { amount: undefined }))], is("retryable", { failureCode: "ZIBAL_AMOUNT_MISSING" })),
    verify("another order id is no success", [exchange("verify", { ...paidBody, orderId: "43" })], is("retryable", { failureCode: "ZIBAL_ORDER_MISMATCHED" })),
    verify("a success without an order id counts", [exchange("verify", { ...paidBody, orderId: "" })], is("paid")),
    verify("a cancelled payment", [exchange("verify", { result: 202 }), exchange("inquiry", report(3))], is("cancelled")),
    ...declined.map((status) => verify(`status ${status} with the customer back`, [exchange("verify", { result: 202 }), exchange("inquiry", report(status))], is("failed", { failureCode: `ZIBAL_STATUS_${status}` }))),
    verify("a forged callback of an unpaid payment", [exchange("verify", { result: 202 }), exchange("inquiry", report(-1))], is("retryable", { failureCode: "ZIBAL_STATUS_MINUS_1" })),
    verify("paid, and Zibal refuses the verify", [exchange("verify", { result: 202 }), exchange("inquiry", report(2))], is("retryable", { failureCode: "ZIBAL_STATUS_2" })),
    ...[-1, 102, 103, 104, 115, 203].map((result) =>
      verify(`verify refused with ${result} says nothing about the money`, [exchange("verify", { result })], { expectError: { code: result === -1 ? "ZIBAL_RESULT_MINUS_1" : `ZIBAL_RESULT_${result}` } }),
    ),
    verify("verify without a result", [exchange("verify", { message: "x" })], { expectError: { code: "UNREADABLE_ANSWER" } }),
    { name: "an authority that is no track id", call: "verify", ctx: { attempt: { id: "42", authority: "abc" } }, expectError: { code: "TRACK_ID_INVALID" } },

    inquiry("inquiry of a verified payment", [exchange("inquiry", report(1))], is("already-verified", { verifiedAmount: { amount: 160_000, unit: "IRR" } })),
    inquiry("a payment whose callback was lost is verified", [exchange("inquiry", report(2)), exchange("verify", paidBody)], is("paid", { refNumber: "12312" })),
    inquiry("a lost verify answer", [exchange("inquiry", report(2)), exchange("verify", { result: 201 }), exchange("inquiry", report(1))], is("already-verified")),
    // `pending` lets the engine end an attempt, and nobody knows how long the page of Zibal works.
    inquiry("nobody has paid yet", [exchange("inquiry", report(-1))], is("retryable")),
    inquiry("nobody has paid, and the page may still work", [exchange("inquiry", report(-1))], is("retryable"), 11 * HOUR),
    inquiry("nobody has paid, and nobody will", [exchange("inquiry", report(-1))], is("pending"), 13 * HOUR),
    inquiry("nobody has paid for a day", [exchange("inquiry", report(-1))], is("failed"), 25 * HOUR),
    inquiry("a refusal while the customer can go on", [exchange("inquiry", report(5))], is("retryable"), 11 * HOUR),
    inquiry("a refusal after the session", [exchange("inquiry", report(5))], is("failed"), 13 * HOUR),
    inquiry("a cancel while the customer can go on", [exchange("inquiry", report(3))], is("retryable"), 11 * HOUR),
    inquiry("a cancel after the session", [exchange("inquiry", report(3))], is("cancelled"), 13 * HOUR),
    inquiry("a reversed payment", [exchange("inquiry", report(18))], is("failed")),
    inquiry("a bank switch error is open", [exchange("inquiry", report(11))], is("retryable"), 71 * HOUR),
    inquiry("a bank switch error ends after 72 h", [exchange("inquiry", report(11))], is("failed"), 73 * HOUR),
    ...[-2, 15, 16, 99].map((status) => inquiry(`status ${status} never ends an attempt`, [exchange("inquiry", report(status))], is("retryable"), 1_000 * HOUR)),
    inquiry("a refused inquiry", [exchange("inquiry", { result: 203 })], { expectError: { code: "ZIBAL_RESULT_203" } }),
    inquiry("an unknown age ends nothing", [exchange("inquiry", report(5))], is("retryable"), 0, { attempt: { id: "42", authority: String(TRACK_ID) } }),

    { name: "a successful callback", call: "parseCallback", ctx: {}, request: { url: `https://x.test/c?trackId=${TRACK_ID}&success=1&status=2&orderId=42` }, expect: { authority: String(TRACK_ID), outcomeHint: "success" } },
    { name: "a cancelled callback", call: "parseCallback", ctx: {}, request: { url: "https://x.test/c?trackId=9&success=0&status=3" }, expect: { authority: "9", outcomeHint: "cancelled" } },
    { name: "a refused callback", call: "parseCallback", ctx: {}, request: { url: "https://x.test/c?trackId=9&success=0&status=5" }, expect: { outcomeHint: "failed" } },
    { name: "a callback without a track id", call: "parseCallback", ctx: {}, request: { url: "https://x.test/c?success=1" }, expectError: { code: "AUTHORITY_MISSING" } },
  ],
});

/** Runs a call and keeps the requests it sent. */
async function capture(call, ctx, answers) {
  const sent = [];
  const queue = [...answers];
  const result = await zibalAdapter[call]({
    credentials,
    mode: "live",
    attempt: { id: "42" },
    amount,
    callbackUrl: "https://api.example.test/payment/callback/42",
    signal: new AbortController().signal,
    logger: createTestLogger().logger,
    fetch: async (url, init) => {
      sent.push({ url, init, body: JSON.parse(init.body) });

      const next = queue.shift();

      if (next instanceof Error) throw next;

      return Response.json(next);
    },
    ...ctx,
  });

  return { result, sent };
}

test("request sends rial, the attempt as order, the mobile that Zibal wants and nothing about the person beyond it", async () => {
  const { sent, result } = await capture(
    "request",
    { amount: { amount: 16_000, unit: "IRT" }, customer: { mobile: "+98 912 345 6789", nationalCode: "0012345679" }, invoice: { id: "i1", ref: { type: "order", id: "1001" } } },
    [{ result: 100, trackId: TRACK_ID }],
  );

  assert.deepEqual(sent[0].body, {
    merchant: "merchant-secret-1",
    amount: 160_000,
    callbackUrl: "https://api.example.test/payment/callback/42",
    orderId: "42",
    description: "order 1001",
    mobile: "09123456789",
  });
  assert.equal(sent[0].init.redirect, "manual");
  assert.ok(Date.now() - Date.parse(result.providerRef.requestedAt) < 5_000);

  const bad = await capture("request", { customer: { mobile: "123" } }, [{ result: 100, trackId: 1 }]);

  assert.equal("mobile" in bad.sent[0].body, false);
});

test("verify sends the stored track id as a number", async () => {
  const { sent } = await capture("verify", { attempt: attempt(), callback: { authority: "1", outcomeHint: "success" } }, [paidBody]);

  assert.deepEqual(sent[0].body, { merchant: "merchant-secret-1", trackId: TRACK_ID });
});

test("a full card number is never handed on, and redact keeps no card, mobile or merchant", async () => {
  const { result } = await capture("verify", { attempt: attempt(), callback }, [{ ...paidBody, cardNumber: "6274121234561234", merchant: "merchant-secret-1", mobile: "09123456789", description: "x" }]);

  assert.equal(result.cardMasked, "627412****1234");
  assert.deepEqual(zibalAdapter.redact(result.providerData), { result: 100, status: 1, amount: 160_000, orderId: "42", refNumber: 12312, paidAt: paidBody.paidAt });
  assert.deepEqual(zibalAdapter.redact(null), {});
});

test("a broken connection has a code, and an abort stays an abort", async () => {
  await assert.rejects(capture("verify", { attempt: attempt() }, [new TypeError("fetch failed", { cause: Object.assign(new Error("x"), { code: "ECONNREFUSED" }) })]), { name: "GatewayError", code: "ECONNREFUSED" });
  await assert.rejects(capture("verify", { attempt: attempt() }, [new TypeError("fetch failed")]), { code: "CONNECTION_FAILED" });

  const controller = new AbortController();

  controller.abort();
  await assert.rejects(capture("verify", { attempt: attempt(), signal: controller.signal }, [new DOMException("aborted", "AbortError")]), { name: "AbortError" });
});

test("the connection test makes a session that nobody can pay, and reads the refusals", async () => {
  const run = async (answer) => (await capture("testConnection", { callbackUrl: "https://api.example.test/payment/callback" }, [answer])).result;
  const { sent, result } = await capture("testConnection", { callbackUrl: "https://api.example.test/payment/callback" }, [{ result: 100, trackId: 1 }]);

  assert.deepEqual(result, { status: "ok" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, `${BASE}/request`);

  for (const code of [102, 103, 104, 106, 112, 115]) {
    const refused = await run({ result: code });

    assert.equal(refused.status, "failed", String(code));
    assert.equal(refused.code, `ZIBAL_RESULT_${code}`);
    assert.match(refused.message, /[\u0600-\u06FF]/);
  }
  assert.deepEqual(await run({ result: 105 }), { status: "unknown", code: "ZIBAL_RESULT_105" });
});

test("the test merchant is known as one", () => {
  assert.equal(zibalDescriptor.testCredentials({ merchant: "zibal" }), true);
  assert.equal(zibalDescriptor.testCredentials(credentials), false);
});
