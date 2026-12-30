import assert from "node:assert/strict";
import test from "node:test";

import { defineSmsTemplates, kavenegarDescriptor } from "../../dist/index.js";
import { kavenegarAdapter, sanitizeKavenegarToken } from "../../dist/server/adapters/index.js";
import { runSmsAdapterContract } from "../../dist/testing/index.js";

const URL = "https://api.kavenegar.com/v1/kv-secret-key/verify/lookup.json";
const notice = { name: "notice", tokens: ["token", "token10"], optional: ["token10"] };
const ok = { return: { status: 200, message: "تایید شد" }, entries: [{ messageid: 8792343, status: 5, statustext: "در صف ارسال", receptor: "09120000000", message: "code 1234", cost: 120 }] };
// An HTTP status above 599 is not valid for a Response: the code travels in the body only.
const refused = (status) => ({ status: status > 599 ? 200 : status, body: { return: { status, message: "x" }, entries: null } });

runSmsAdapterContract(test, {
  adapter: kavenegarAdapter,
  credentials: { apiKey: "kv-secret-key" },
  mapping: { pattern: "otp" },
  fixtures: [
    {
      name: "sent with Persian digits normalized",
      ctx: { tokens: { token: "۱۲۳۴" } },
      http: [{ method: "POST", url: URL, body: "receptor=09120000000&template=otp&token=1234", response: { status: 200, body: ok } }],
      expect: { status: "sent", messageId: "8792343" },
    },
    {
      name: "one entry as an object, not in a list",
      http: [{ method: "POST", url: URL, response: { status: 200, body: { ...ok, entries: ok.entries[0] } } }],
      expect: { status: "sent", messageId: "8792343" },
    },
    { name: "accepted without entries", http: [{ method: "POST", url: URL, response: { status: 200, body: { ...ok, entries: null } } }], expect: { status: "sent" } },
    {
      name: "empty optional tokens are left out",
      ctx: { template: notice, tokens: { token: "A1", token10: "" } },
      http: [{ method: "POST", url: URL, body: "receptor=09120000000&template=otp&token=A1", response: { status: 200, body: ok } }],
      expect: { status: "sent" },
    },
    {
      name: "token10 keeps at most 5 spaces",
      ctx: { template: notice, tokens: { token: "x", token10: "a b c d e f g" } },
      http: [{ method: "POST", url: URL, body: "receptor=09120000000&template=otp&token=x&token10=a+b+c+d+e+f", response: { status: 200, body: ok } }],
      expect: { status: "sent" },
    },
    { name: "411 is INVALID_RECEPTOR", http: [{ method: "POST", url: URL, response: refused(411) }], expect: { status: "failed", failureCode: "INVALID_RECEPTOR" } },
    { name: "424 is TEMPLATE_UNKNOWN", http: [{ method: "POST", url: URL, response: refused(424) }], expect: { status: "failed", failureCode: "TEMPLATE_UNKNOWN" } },
    { name: "431 is INVALID_TOKENS", http: [{ method: "POST", url: URL, response: refused(431) }], expect: { status: "failed", failureCode: "INVALID_TOKENS" } },
    { name: "418 (credit) is an account problem", http: [{ method: "POST", url: URL, response: refused(418) }], expectError: { code: "PROVIDER_ACCOUNT" } },
    { name: "403 (wrong API key) is an account problem", http: [{ method: "POST", url: URL, response: refused(403) }], expectError: { code: "PROVIDER_ACCOUNT" } },
    { name: "429 IP restricted is an account problem", http: [{ method: "POST", url: URL, response: refused(429) }], expectError: { code: "PROVIDER_ACCOUNT" } },
    { name: "451 rate limit is a provider error", http: [{ method: "POST", url: URL, response: refused(451) }], expectError: { code: "PROVIDER_ERROR" } },
    ...[401, 403, 407, 416, 418, 426, 429, 501].map((status) => ({ name: `${status} is PROVIDER_ACCOUNT (table)`, http: [{ method: "POST", url: URL, response: refused(status) }], expectError: { code: "PROVIDER_ACCOUNT" } })),
    ...[
      [400, "INVALID_TOKENS"],
      [406, "INVALID_TOKENS"],
      [411, "INVALID_RECEPTOR"],
      [413, "INVALID_TOKENS"],
      [420, "INVALID_TOKENS"],
      [422, "INVALID_TOKENS"],
      [424, "TEMPLATE_UNKNOWN"],
      [428, "INVALID_TOKENS"],
      [431, "INVALID_TOKENS"],
      [432, "TEMPLATE_UNKNOWN"],
      [607, "INVALID_TOKENS"],
    ].map(([status, failureCode]) => ({ name: `${status} is ${failureCode} (table)`, http: [{ method: "POST", url: URL, response: refused(status) }], expect: { status: "failed", failureCode } })),
    ...[402, 409, 451, 499, 500].map((status) => ({ name: `${status} is PROVIDER_ERROR (table)`, http: [{ method: "POST", url: URL, response: refused(status) }], expectError: { code: "PROVIDER_ERROR" } })),
    { name: "a token longer than 100 characters throws INVALID_TOKENS without calling fetch", ctx: { tokens: { token: "9".repeat(101) } }, http: [], expectError: { code: "INVALID_TOKENS" } },
    { name: "a token of exactly 100 characters is sent whole", ctx: { tokens: { token: "9".repeat(100) } }, http: [{ method: "POST", url: URL, body: `receptor=09120000000&template=otp&token=${"9".repeat(100)}`, response: { status: 200, body: ok } }], expect: { status: "sent" } },
    { name: "underscore is removed from token", ctx: { tokens: { token: "ab_cd" } }, http: [{ method: "POST", url: URL, body: "receptor=09120000000&template=otp&token=abcd", response: { status: 200, body: ok } }], expect: { status: "sent" } },
    { name: "underscore counts as a space in token10", ctx: { template: notice, tokens: { token: "x", token10: "a_b_c_d_e_f_g" } }, http: [{ method: "POST", url: URL, body: "receptor=09120000000&template=otp&token=x&token10=a+b+c+d+e+f", response: { status: 200, body: ok } }], expect: { status: "sent" } },
    { name: "a non-JSON 200 body is transient, not sent", http: [{ method: "POST", url: URL, response: { status: 200, body: "<html>proxy</html>" } }], expectError: { code: "PROVIDER_ERROR" } },
    { name: "a JSON 200 body without a return status is transient, not sent", http: [{ method: "POST", url: URL, response: { status: 200, body: { entries: [] } } }], expectError: { code: "PROVIDER_ERROR" } },
    { name: "a non-JSON 500 is transient", http: [{ method: "POST", url: URL, response: { status: 500, body: "oops" } }], expectError: { code: "PROVIDER_ERROR" } },
  ],
});

test("the lookup URL builder is not public", async () => {
  const adapters = await import("../../dist/server/adapters/index.js");

  assert.equal("KAVENEGAR_LOOKUP_URL" in adapters, false);
});

test("sanitizeKavenegarToken", () => {
  assert.equal(sanitizeKavenegarToken("token", "۱۲ ۳۴‌"), "1234");
  assert.equal(sanitizeKavenegarToken("token2", "a\nb\tc"), "abc");
  assert.equal(sanitizeKavenegarToken("token3", "a_b"), "ab");
  assert.equal(sanitizeKavenegarToken("token10", "علی‌رضا   محمدی"), "علی رضا محمدی");
  assert.equal(sanitizeKavenegarToken("token20", "1 2 3 4 5 6 7 8 9 10"), "1 2 3 4 5 6 7 8 9");
});

test("redact keeps only ids and statuses", () => {
  assert.deepEqual(kavenegarAdapter.redact(ok), { return: { status: 200 }, entries: [{ messageid: 8792343, status: 5, statustext: "در صف ارسال", cost: 120 }] });
  assert.equal(kavenegarAdapter.redact("text"), null);
});

test("redact reads one entry as an object and drops anything else", () => {
  const stored = [{ messageid: 8792343, status: 5, statustext: "در صف ارسال", cost: 120 }];

  assert.deepEqual(kavenegarAdapter.redact({ ...ok, entries: ok.entries[0] }).entries, stored);
  assert.deepEqual(kavenegarAdapter.redact({ ...ok, entries: [null, ok.entries[0], "x"] }).entries, stored);
  for (const entries of [null, undefined, "x", 7, []]) assert.deepEqual(kavenegarAdapter.redact({ ...ok, entries }).entries, []);
});

test("templates must use Kavenegar token names and a required token", () => {
  const define = (def) => () => defineSmsTemplates([kavenegarDescriptor], { a: { ...def, providers: { kavenegar: { pattern: "a" } } } });

  assert.doesNotThrow(define({ tokens: ["token", "token10"], optional: ["token10"] }));
  assert.throws(define({ tokens: ["code"] }), /does not fit kavenegar/);
  assert.throws(define({ tokens: ["token", "token2"], optional: ["token"] }), /does not fit kavenegar/);
});
