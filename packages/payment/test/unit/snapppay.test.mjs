import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { snapppayDescriptor } from "../../dist/index.js";
import { snapppayAdapter } from "../../dist/server/adapters/index.js";
import { runAdapterContract } from "../../dist/testing/index.js";

import { connectionLost, fakeSnapppay } from "../fake-snapppay.mjs";

const HOUR = 3_600_000;
const credentials = { baseUrl: "https://api.snapppay.test/", clientId: "client-1", clientSecret: "secret-ü-2", username: "user-3", password: "password-4" };
const adapter = snapppayAdapter();
const money = (amount, unit = "IRR") => ({ amount, unit });
const amount = money(3_700_000);
const items = [
  { id: "101", title: "کالای A", quantity: 2, unitPrice: money(1_500_000) },
  { id: "sku-b", title: "کالای B", quantity: 1, unitPrice: money(70_000, "IRT") },
];
const customer = { mobile: "09120000000" };
const returned = { authority: "", outcomeHint: "success", providerRef: { returnedOk: true } };

runAdapterContract(test, { adapter, credentials, fixtures: [] });

function setup(options) {
  const provider = fakeSnapppay(options);
  const { logger } = createTestLogger({ level: "debug" });
  const context = (extra = {}) => ({
    credentials,
    mode: "sandbox",
    attempt: { id: "7" },
    amount,
    callbackUrl: "https://api.example.test/payment/callback/7",
    fetch: provider.fetch,
    signal: new AbortController().signal,
    logger,
    ...extra,
  });

  /** Requests a payment; returns its attempt as CMS would hand it back, `ageMs` old. */
  async function requested({ ageMs = 0, ...extra } = {}) {
    const result = await adapter.request(context({ items, customer, ...extra }));

    provider.calls.length = 0;

    return { id: "7", authority: result.authority, providerRef: { ...result.providerRef, requestedAt: new Date(Date.now() - ageMs).toISOString() } };
  }

  const payment = () => [...provider.payments.values()][0];

  return { provider, context, requested, payment };
}

test("request sends one cart in rial with the discount, and a transaction id that SnappPay accepts", async () => {
  const { provider, context } = setup();
  const result = await adapter.request(context({ items, customer, amount: money(3_515_000) }));
  const [login, create] = provider.calls;

  assert.equal(login.url, "https://api.snapppay.test/api/online/v1/oauth/token");
  assert.equal(login.headers.Authorization, `Basic ${Buffer.from("client-1:secret-ü-2").toString("base64")}`);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(login.body)), { grant_type: "password", scope: "online-merchant", username: "user-3", password: "password-4" });

  const { transactionId, cartList, ...body } = create.body;

  assert.equal(create.url, "https://api.snapppay.test/api/online/payment/v1/token");
  assert.match(transactionId, /^T[0-9a-f]{32}$/);
  assert.deepEqual(body, { amount: 3_515_000, discountAmount: 185_000, externalSourceAmount: 0, paymentMethodTypeDto: "INSTALLMENT", mobile: "+989120000000", returnURL: "https://api.example.test/payment/callback/7" });

  const [{ cartItems, ...cart }] = cartList;

  assert.deepEqual(cart, { cartId: 1, totalAmount: 3_700_000, shippingAmount: 0, taxAmount: 0, isShipmentIncluded: true, isTaxIncluded: true });
  assert.deepEqual(cartItems[0], { id: 101, name: "کالای A", category: "general", count: 2, amount: 1_500_000, commissionType: 100 });
  assert.equal(cartItems[1].amount, 700_000);
  assert.ok(Number.isSafeInteger(cartItems[1].id) && cartItems[1].id > 0 && cartItems[1].id < 2 ** 31);
  assert.deepEqual(result.redirect, { method: "GET", url: "https://pay.snapppay.test/?token=pt-1" });
  assert.equal(result.authority, transactionId);
  assert.equal(result.providerRef.paymentToken, "pt-1");

  // The same attempt asked twice gives two ids: SnappPay refuses one that it knows.
  assert.notEqual((await adapter.request(context({ items, customer }))).authority, transactionId);
});

test("category and commission type come from the options", async () => {
  const { provider, context } = setup();

  await snapppayAdapter({ category: "mobile", commissionType: 200 }).request(context({ items, customer }));

  const [item] = provider.calls[1].body.cartList[0].cartItems;

  assert.deepEqual([item.category, item.commissionType], ["mobile", 200]);
});

test("request refuses what SnappPay forbids before it calls SnappPay", async () => {
  const { provider, context } = setup();

  await assert.rejects(adapter.request(context({ items, customer, amount: money(3_885_000) })), { code: "SURCHARGE_FORBIDDEN" });
  await assert.rejects(adapter.request(context({ items })), { code: "MOBILE_REQUIRED" });
  await assert.rejects(adapter.request(context({ items, customer: { mobile: "12" } })), { code: "MOBILE_REQUIRED" });
  await assert.rejects(adapter.request(context({ customer })), { code: "ITEMS_MISSING" });
  await assert.rejects(adapter.request(context({ customer, items: [{ ...items[0], quantity: 0.5 }] })), { code: "ITEMS_INVALID" });
  assert.equal(provider.calls.length, 0);
});

test("a refused request, a refused login and an odd payment page are errors with a code", async () => {
  const { provider, context } = setup();
  const refuse = (body, status) => ({ before: () => Response.json(body, { status }) });

  // The first `token` is the login.
  provider.steps.token = [undefined, refuse({ successful: false, errorData: { errorCode: 1008 } }, 409)];
  await assert.rejects(adapter.request(context({ items, customer })), { code: "SNAPPPAY_1008" });
  provider.steps.token = [undefined, refuse({ successful: true, response: { paymentToken: "x", paymentPageUrl: "javascript:alert(1)" } }, 200)];
  await assert.rejects(adapter.request(context({ items, customer })), { code: "UNREADABLE_ANSWER" });
  await assert.rejects(adapter.request(setup({ login: { status: 401, body: { error: "unauthorized" } } }).context({ items, customer })), { code: "SNAPPPAY_LOGIN_REFUSED" });
});

test("an OK callback verifies, settles and proves the amount by the status", async () => {
  const { provider, context, requested, payment } = setup();
  const attempt = await requested();
  const result = await adapter.verify(context({ attempt, callback: { ...returned, authority: attempt.authority } }));

  assert.equal(result.status, "paid");
  assert.deepEqual({ ...result.verifiedAmount }, amount);
  assert.equal(result.refNumber, attempt.authority);
  assert.deepEqual(provider.names(), ["token", "status", "verify", "status", "settle", "status"]);
  assert.equal(payment().status, "SETTLE");

  provider.calls.length = 0;
  assert.equal((await adapter.verify(context({ attempt, callback: returned }))).status, "already-verified");
  assert.deepEqual(provider.names(), ["token", "status"]);
});

test("an IRT invoice is compared in rial", async () => {
  const { context, requested } = setup();
  const attempt = await requested({ amount: money(370_000, "IRT") });

  assert.equal((await adapter.verify(context({ attempt, amount: money(370_000, "IRT"), callback: returned }))).status, "paid");
});

test("a verify or settle whose answer is lost is found in the status", async () => {
  for (const [step, fault, names] of [
    ["verify", { after: connectionLost() }, ["token", "status", "verify", "status", "settle", "status"]],
    ["verify", connectionLost(), ["token", "status", "verify", "status", "verify", "status", "settle", "status"]],
    ["settle", { after: connectionLost() }, ["token", "status", "verify", "status", "settle", "status"]],
  ]) {
    const { provider, context, requested } = setup();
    const attempt = await requested();

    provider.steps[step] = [fault];
    assert.equal((await adapter.verify(context({ attempt, callback: returned }))).status, "paid");
    assert.deepEqual(provider.names(), names);
  }
});

test("a verify that SnappPay refuses is not repeated and not final, and the worker goes on with it", async () => {
  const { provider, context, requested } = setup();
  const attempt = await requested();

  provider.steps.verify = [{ before: () => Response.json({ successful: false, errorData: { errorCode: 1000 } }, { status: 500 }) }];

  const first = await adapter.verify(context({ attempt, callback: returned }));

  assert.deepEqual([first.status, first.failureCode], ["retryable", "SNAPPPAY_1000"]);
  assert.equal(provider.names().filter((name) => name === "verify").length, 1);

  // CMS keeps what the callback brought.
  const later = { ...attempt, providerRef: { ...attempt.providerRef, returnedOk: true } };

  assert.equal((await adapter.inquiry(context({ attempt: later }))).status, "paid");
});

test("a settle that does not work leaves the payment open, and the next inquiry settles it", async () => {
  const { provider, context, requested, payment } = setup();
  const attempt = await requested();

  provider.steps.settle = [connectionLost()];

  const first = await adapter.verify(context({ attempt, callback: returned }));

  assert.deepEqual([first.status, first.failureCode], ["retryable", "NO_ANSWER"]);
  assert.equal(payment().status, "VERIFY");
  assert.equal((await adapter.inquiry(context({ attempt }))).status, "paid");
});

test("without a known OK the worker never verifies", async () => {
  const { provider, context, requested } = setup();
  const attempt = await requested();

  assert.equal((await adapter.inquiry(context({ attempt }))).status, "pending");
  assert.deepEqual(provider.names(), ["token", "status"]);

  const old = { ...attempt, providerRef: { ...attempt.providerRef, requestedAt: new Date(Date.now() - 25 * HOUR).toISOString() } };

  assert.equal((await adapter.inquiry(context({ attempt: old }))).status, "failed");
  assert.equal((await adapter.inquiry(context({ attempt: { ...old, providerRef: { ...old.providerRef, returnedOk: true } } }))).status, "failed");
  assert.equal(provider.names().includes("verify"), false);
});

test("a FAILED callback ends the attempt, unless an OK came before", async () => {
  const { provider, context, requested } = setup();
  const attempt = await requested();
  const failed = { authority: attempt.authority, outcomeHint: "failed" };

  assert.equal((await adapter.verify(context({ attempt, callback: failed }))).status, "failed");
  assert.equal(provider.names().includes("verify"), false);
  assert.equal((await adapter.verify(context({ attempt, callback: { ...failed, outcomeHint: "unknown" } }))).status, "pending");
  assert.equal((await adapter.verify(context({ attempt: { ...attempt, providerRef: { ...attempt.providerRef, returnedOk: true } }, callback: failed }))).status, "paid");
});

test("the other states", async () => {
  const { context, requested, payment } = setup();
  const attempt = await requested();
  const ask = async (status) => {
    payment().status = status;

    return (await adapter.inquiry(context({ attempt }))).status;
  };

  assert.equal(await ask("REVERT"), "failed");
  assert.equal(await ask("CANCEL"), "cancelled");
  assert.equal(await ask("SOMETHING_NEW"), "retryable");
});

test("a settled payment with another amount is not recorded and not called a mismatch, and an error line names it", async () => {
  for (const wrong of [1_000, undefined]) {
    const provider = fakeSnapppay();
    const { logger, entries } = createTestLogger({ level: "debug" });
    const context = (extra) => ({ credentials, mode: "live", attempt: { id: "7" }, amount, callbackUrl: "https://x.test/7", fetch: provider.fetch, signal: new AbortController().signal, logger, ...extra });
    const { authority, providerRef } = await adapter.request(context({ items, customer }));
    const [payment] = provider.payments.values();

    Object.assign(payment, { status: "SETTLE", amount: wrong });

    const result = await adapter.inquiry(context({ attempt: { id: "7", authority, providerRef } }));

    assert.deepEqual([result.status, result.failureCode, result.verifiedAmount], ["retryable", "SNAPPPAY_AMOUNT_MISMATCHED", undefined]);
    assert.equal(entries.filter((line) => line.event === "payment.provider.amount_mismatched" && line.level === "error").length, 1);
  }
});

test("a status of another transaction, or none, is an error", async () => {
  const { provider, context, requested, payment } = setup();
  const attempt = await requested();

  payment().transactionId = "T-other";
  await assert.rejects(adapter.inquiry(context({ attempt })), { code: "SNAPPPAY_TRANSACTION_MISMATCHED" });
  provider.payments.clear();
  await assert.rejects(adapter.inquiry(context({ attempt })), { code: "SNAPPPAY_1007" });
  await assert.rejects(adapter.inquiry(context({ attempt: { id: "7", authority: "T1" } })), { code: "PAYMENT_TOKEN_MISSING" });
});

test("a timeout passes unchanged", async () => {
  const { provider, context, requested } = setup();
  const attempt = await requested();
  const controller = new AbortController();

  provider.steps.verify = [
    {
      before: () => {
        controller.abort();
        throw controller.signal.reason;
      },
    },
  ];
  await assert.rejects(adapter.verify(context({ attempt, callback: returned, signal: controller.signal })), { name: "AbortError" });
});

async function settled(options) {
  const env = setup(options);
  const attempt = await env.requested();

  await adapter.verify(env.context({ attempt, callback: returned }));
  env.provider.calls.length = 0;

  return { ...env, attempt };
}

test("cancel cancels once, also when the answer is lost or the task runs again", async () => {
  const { provider, context, attempt, payment } = await settled();

  provider.steps.cancel = [{ after: connectionLost() }];
  assert.equal((await adapter.cancel(context({ attempt }))).status, "succeeded");
  assert.equal(payment().status, "CANCEL");
  assert.equal((await adapter.cancel(context({ attempt }))).status, "succeeded");
  assert.equal(provider.names().filter((name) => name === "cancel").length, 1);
});

test("cancel that may have happened stays open, and one before the settle is not sent", async () => {
  const { provider, context, attempt, payment } = await settled();

  provider.steps.cancel = [connectionLost()];
  assert.deepEqual(await adapter.cancel(context({ attempt })), { status: "pending", failureCode: "NO_ANSWER" });
  assert.equal(payment().status, "SETTLE");
  provider.calls.length = 0;
  payment().status = "VERIFY";
  await assert.rejects(adapter.cancel(context({ attempt })), { code: "SNAPPPAY_NOT_SETTLED" });
  assert.equal(provider.names().includes("cancel"), false);
});

test("update sends the new total with the items that are left, and never twice", async () => {
  const { provider, context, attempt, payment } = await settled();
  const left = [{ ...items[0], quantity: 1 }];
  const input = context({ attempt, items: left, amount: money(150_000, "IRT") });

  provider.steps.update = [{ after: connectionLost() }];
  assert.equal((await adapter.update(input)).status, "succeeded");
  assert.equal(payment().amount, 1_500_000);

  const { cartList, ...body } = provider.calls.find((call) => call.name === "update").body;

  assert.deepEqual(body, { paymentToken: "pt-1", amount: 1_500_000, discountAmount: 0, externalSourceAmount: 0, paymentMethodTypeDto: "INSTALLMENT" });
  assert.deepEqual(cartList[0].cartItems.map(({ id, count }) => [id, count]), [[101, 1]]);
  assert.equal((await adapter.update(input)).status, "succeeded");
  assert.equal(provider.names().filter((name) => name === "update").length, 1);
});

test("update that cannot be right fails at once, and one that may have happened stays open", async () => {
  const { provider, context, attempt, payment } = await settled();
  const left = [items[0]];

  assert.deepEqual(await adapter.update(context({ attempt, items: left, amount: money(3_100_000) })), { status: "failed", failureCode: "ITEMS_SUM_MISMATCH" });
  assert.equal(provider.calls.length, 0);
  provider.steps.update = [connectionLost()];
  assert.deepEqual(await adapter.update(context({ attempt, items: left, amount: money(3_000_000) })), { status: "pending", failureCode: "NO_ANSWER" });
  payment().amount = 2_000_000;
  assert.equal((await adapter.update(context({ attempt, items: left, amount: money(3_000_000) }))).failureCode, "SNAPPPAY_AMOUNT_BELOW_TARGET");
  payment().status = "CANCEL";
  assert.equal((await adapter.update(context({ attempt, items: left, amount: money(3_000_000) }))).status, "succeeded");
});

test("a refund whose answer and status are both lost is open, never a counted failure", async () => {
  const { provider, context, attempt, payment } = await settled();
  const left = [items[0]];
  const input = context({ attempt, items: left, amount: money(3_000_000) });
  const answer = (status, body) => ({ before: () => Response.json(body, { status }) });

  // Done at SnappPay, but neither the answer nor the status comes back: the first status is read before the update.
  provider.steps.update = [{ after: connectionLost() }];
  provider.steps.status = [undefined, connectionLost()];
  assert.deepEqual(await adapter.update(input), { status: "pending", failureCode: "NO_ANSWER" });
  assert.equal(payment().amount, 3_000_000);
  assert.equal((await adapter.update({ ...input, previous: { failureCode: "NO_ANSWER" } })).status, "succeeded");
  assert.equal(provider.names().filter((name) => name === "update").length, 1);

  provider.steps.cancel = [answer(503, { successful: false })];
  assert.deepEqual(await adapter.cancel(context({ attempt })), { status: "pending", failureCode: "HTTP_503" });

  // Refused, and the status says that nothing happened. After a `pending` nothing counts tries, so it is final.
  const refused = answer(400, { successful: false, errorData: { errorCode: 1011 } });

  provider.steps.cancel = [refused, refused];
  await assert.rejects(adapter.cancel(context({ attempt })), { code: "SNAPPPAY_1011" });

  const { status, failureCode } = await adapter.cancel(context({ attempt, previous: { failureCode: "HTTP_503" } }));

  assert.deepEqual([status, failureCode], ["failed", "SNAPPPAY_1011"]);
});

test("eligibility gives the texts of SnappPay unchanged, and asks for a mobile first", async () => {
  const { provider, context } = setup();

  assert.deepEqual(await adapter.eligibility(context({ customer })), { eligible: true, title: "۴ قسط", description: "بدون کارمزد" });
  assert.equal(provider.calls[1].url, "https://api.snapppay.test/api/online/offer/v1/eligible?amount=3700000");
  assert.deepEqual(await adapter.eligibility(context()), { eligible: false, reason: "MOBILE_REQUIRED" });
  assert.deepEqual(await adapter.eligibility(setup({ eligible: { eligible: false, title_message: null } }).context({ customer })), { eligible: false, reason: "PROVIDER_REFUSED" });
});

test("the callback form", async () => {
  const post = (fields) => adapter.parseCallback(new Request("https://x.test/7", { method: "POST", body: new URLSearchParams(fields) }));

  assert.deepEqual(await post({ transactionId: "T1", state: "OK", amount: "1" }), { authority: "T1", outcomeHint: "success", providerRef: { returnedOk: true } });
  assert.deepEqual(await post({ transactionId: "T1", state: "FAILED" }), { authority: "T1", outcomeHint: "failed" });
  assert.deepEqual(await post({ transactionId: "T1" }), { authority: "T1", outcomeHint: "unknown" });
  assert.equal((await adapter.parseCallback(new Request("https://x.test/7?transactionId=T1&state=OK"))).outcomeHint, "success");
  await assert.rejects(post({ state: "OK" }), { code: "AUTHORITY_MISSING" });
});

test("the connection test logs in and asks for an offer, and moves nothing", async () => {
  const run = async (options, steps = {}) => {
    const { provider, context } = setup(options);

    Object.assign(provider.steps, steps);

    return { result: await adapter.testConnection(context()), provider };
  };
  const good = await run();

  assert.deepEqual(good.result, { status: "ok" });
  assert.deepEqual(good.provider.names(), ["token", "eligible"]);
  // Not eligible is an answer about the customer's offer, not about the credentials.
  assert.equal((await run({ eligible: { eligible: false } })).result.status, "ok");

  const refused = (await run({ login: { status: 401, body: { error: "unauthorized" } } })).result;

  assert.deepEqual([refused.status, refused.code], ["failed", "SNAPPPAY_LOGIN_REFUSED"]);

  // A wrong base URL or a rate limit is no word about the credentials: the engine makes `unknown` of an error.
  for (const status of [404, 408, 429, 503]) await assert.rejects(run({ login: { status, body: { error: "x" } } }), { code: `HTTP_${status}` });

  const silent = (await run({}, { token: [connectionLost()] })).result;

  assert.deepEqual([silent.status, silent.code], ["unknown", "UND_ERR_SOCKET"]);
  assert.match(silent.message, /IP/);

  const blocked = (await run({}, { eligible: [{ before: () => Response.json({ successful: false, errorData: { errorCode: 1013 } }, { status: 401 }) }] })).result;

  assert.deepEqual([blocked.status, blocked.code], ["failed", "SNAPPPAY_1013"]);
});

test("the base URL must be https and hold no credentials, query or space", () => {
  const accepts = (baseUrl) => snapppayDescriptor.credentials.safeParse({ ...credentials, baseUrl }).success;

  assert.ok(accepts("https://api.snapppay.test"));
  assert.ok(accepts("https://api.snapppay.test:8443/base/"));
  for (const bad of ["http://api.snapppay.test", "https://user:pw@api.test", "https://api.test/?a=1", "https://", "api.test", "https://a b"]) assert.equal(accepts(bad), false, bad);
});
