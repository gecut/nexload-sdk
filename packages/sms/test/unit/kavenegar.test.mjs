import assert from "node:assert/strict";
import test from "node:test";

import { defineSmsTemplates, kavenegarDescriptor } from "../../dist/index.js";
import { kavenegarAdapter, sanitizeKavenegarToken } from "../../dist/server/adapters/index.js";
import { runSmsAdapterContract } from "../../dist/testing/index.js";

const URL = "https://api.kavenegar.com/v1/kv-secret-key/verify/lookup.json";
const notice = { name: "notice", tokens: ["token", "token10"], optional: ["token10"] };
const ok = { return: { status: 200, message: "تایید شد" }, entries: [{ messageid: 8792343, status: 5, statustext: "در صف ارسال", receptor: "09120000000", message: "code 1234", cost: 120 }] };
const refused = (status) => ({ status, body: { return: { status, message: "x" }, entries: null } });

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
    { name: "429 (rate limit) is transient", http: [{ method: "POST", url: URL, response: refused(429) }], expectError: { code: "PROVIDER_ERROR" } },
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
  assert.equal(sanitizeKavenegarToken("token10", "علی‌رضا   محمدی"), "علی رضا محمدی");
  assert.equal(sanitizeKavenegarToken("token20", "1 2 3 4 5 6 7 8 9 10"), "1 2 3 4 5 6 7 8 9");
});

test("redact keeps only ids and statuses", () => {
  assert.deepEqual(kavenegarAdapter.redact(ok), { return: { status: 200 }, entries: [{ messageid: 8792343, status: 5, statustext: "در صف ارسال", cost: 120 }] });
  assert.equal(kavenegarAdapter.redact("text"), null);
});

test("templates must use Kavenegar token names and a required token", () => {
  const define = (def) => () => defineSmsTemplates([kavenegarDescriptor], { a: { ...def, providers: { kavenegar: { pattern: "a" } } } });

  assert.doesNotThrow(define({ tokens: ["token", "token10"], optional: ["token10"] }));
  assert.throws(define({ tokens: ["code"] }), /does not fit kavenegar/);
  assert.throws(define({ tokens: ["token", "token2"], optional: ["token"] }), /does not fit kavenegar/);
});
