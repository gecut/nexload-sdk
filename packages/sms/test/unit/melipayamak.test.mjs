import assert from "node:assert/strict";
import test from "node:test";

import { defineSmsTemplates, melipayamakDescriptor } from "../../dist/index.js";
import { melipayamakAdapter, sanitizeMelipayamakToken } from "../../dist/server/adapters/index.js";
import { runSmsAdapterContract } from "../../dist/testing/index.js";

const URL = "https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber";
const form = (text, bodyId = 123456) => `username=user1&password=mp-secret-key&to=09120000000&bodyId=${bodyId}&text=${text}`;
const recId = "2061123456789012345";
const answer = (Value) => ({ status: 200, body: { Value, RetStatus: 1, StrRetStatus: "Ok" } });
const three = { name: "three", tokens: ["token", "token10", "token2"], optional: ["token10"] };

runSmsAdapterContract(test, {
  adapter: melipayamakAdapter,
  credentials: { username: "user1", password: "mp-secret-key" },
  mapping: { bodyId: 123456 },
  fixtures: [
    { name: "sent (JSON body)", ctx: { tokens: { token: "۴۸۲۱" } }, http: [{ method: "POST", url: URL, body: form("4821"), response: answer(recId) }], expect: { status: "sent", messageId: recId } },
    { name: "sent (bare string body)", http: [{ method: "POST", url: URL, body: form("1234"), response: { status: 200, body: recId } }], expect: { status: "sent", messageId: recId } },
    {
      name: "an empty optional token keeps its slot",
      ctx: { template: three, tokens: { token: "a", token10: "", token2: "b" } },
      http: [{ method: "POST", url: URL, body: form("a%3B%3Bb"), response: answer(recId) }],
      expect: { status: "sent" },
    },
    {
      name: "mapping args set the order",
      ctx: { template: { name: "two", tokens: ["token", "token2"], optional: [] }, tokens: { token: "a", token2: "b" }, mapping: { bodyId: 7, args: ["token2", "token"] } },
      http: [{ method: "POST", url: URL, body: form("b%3Ba", 7), response: answer(recId) }],
      expect: { status: "sent" },
    },
    { name: "a semicolon inside a token does not split it", ctx: { tokens: { token: "x;y" } }, http: [{ method: "POST", url: URL, body: form("x%D8%9By"), response: answer(recId) }], expect: { status: "sent" } },
    { name: "-4 is TEMPLATE_UNKNOWN", http: [{ method: "POST", url: URL, response: answer("-4") }], expect: { status: "failed", failureCode: "TEMPLATE_UNKNOWN" } },
    { name: "18 is INVALID_RECEPTOR", http: [{ method: "POST", url: URL, response: answer("18") }], expect: { status: "failed", failureCode: "INVALID_RECEPTOR" } },
    { name: "2 (credit) is an account problem", http: [{ method: "POST", url: URL, response: answer("2") }], expectError: { code: "PROVIDER_ACCOUNT" } },
    { name: "0 (wrong username or password) is an account problem", http: [{ method: "POST", url: URL, response: answer("0") }], expectError: { code: "PROVIDER_ACCOUNT" } },
    { name: "-110 (panel password refused, a web service key is needed) is an account problem", http: [{ method: "POST", url: URL, response: answer("-110") }], expectError: { code: "PROVIDER_ACCOUNT" } },
    { name: "6 (outage) is transient", http: [{ method: "POST", url: URL, response: answer("6") }], expectError: { code: "PROVIDER_ERROR" } },
    ...["0", "2", "-1", "-3", "-7", "-108", "-109", "-110", "-111", "10", "12"].map((code) => ({ name: `${code} is PROVIDER_ACCOUNT (table)`, http: [{ method: "POST", url: URL, response: answer(code) }], expectError: { code: "PROVIDER_ACCOUNT" } })),
    ...[
      ["-10", "INVALID_TOKENS"],
      ["-5", "INVALID_TOKENS"],
      ["-4", "TEMPLATE_UNKNOWN"],
      ["-2", "INVALID_RECEPTOR"],
      ["7", "INVALID_TOKENS"],
      ["16", "INVALID_RECEPTOR"],
      ["17", "INVALID_TOKENS"],
      ["18", "INVALID_RECEPTOR"],
      ["35", "INVALID_RECEPTOR"],
    ].map(([code, failureCode]) => ({ name: `${code} is ${failureCode} (table)`, http: [{ method: "POST", url: URL, response: answer(code) }], expect: { status: "failed", failureCode } })),
    ...["-6", "6", "11", "19", "99"].map((code) => ({ name: `${code} is PROVIDER_ERROR (table)`, http: [{ method: "POST", url: URL, response: answer(code) }], expectError: { code: "PROVIDER_ERROR" } })),
    { name: "HTTP 500 is transient", http: [{ method: "POST", url: URL, response: { status: 500, body: "oops" } }], expectError: { code: "PROVIDER_ERROR" } },
  ],
});

test("sanitizeMelipayamakToken", () => {
  assert.equal(sanitizeMelipayamakToken(" ۱۲\n۳ "), "12 3");
  assert.equal(sanitizeMelipayamakToken("a;b"), "a؛b");
  assert.equal(sanitizeMelipayamakToken("می‌خواهم"), "می‌خواهم");
});

test("redact keeps the status fields only", () => {
  assert.deepEqual(melipayamakAdapter.redact({ Value: recId, RetStatus: 1, StrRetStatus: "Ok", extra: "x" }), { Value: recId, RetStatus: 1, StrRetStatus: "Ok" });
});

test("args must name template tokens", () => {
  const define = (args) => () => defineSmsTemplates([melipayamakDescriptor], { a: { tokens: ["token"], providers: { melipayamak: { bodyId: 1, args } } } });

  assert.doesNotThrow(define(["token"]));
  assert.throws(define(["nope"]), /does not fit melipayamak/);
});
