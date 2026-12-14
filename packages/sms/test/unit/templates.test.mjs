import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { checkTokens, defineSmsAdapterDescriptor, defineSmsTemplates, isSmsError, mockSmsDescriptor, redactTokens } from "../../dist/index.js";

const other = defineSmsAdapterDescriptor({
  type: "other",
  credentials: z.object({ k: z.string() }),
  mapping: z.object({ id: z.number().int() }),
  checkTemplate: (template) => (template.tokens.includes("bad") ? "token bad is not allowed" : undefined),
});
const templates = defineSmsTemplates([mockSmsDescriptor, other], {
  otp: { tokens: ["token"], sensitive: true, providers: { mock: { template: "otp" }, other: { id: 1 } } },
  notice: { tokens: ["token", "token10"], optional: ["token10"], providers: { mock: { template: "notice" } } },
});
const define = (definitions) => () => defineSmsTemplates([mockSmsDescriptor, other], definitions);
const code = (expected) => (error) => isSmsError(error) && error.code === expected;

test("resolves templates", () => {
  assert.deepEqual(templates.names, ["otp", "notice"]);
  assert.deepEqual(templates.get("otp"), { name: "otp", tokens: ["token"], optional: [], sensitive: true, ttlMs: 600_000, providers: { mock: { template: "otp" }, other: { id: 1 } } });
  assert.equal(templates.get("notice").sensitive, false);
  assert.equal(templates.get("notice").ttlMs, null);
  assert.equal(templates.get("missing"), undefined);
  assert.equal(templates.get("toString"), undefined);
  assert.deepEqual(templates.unmappedFor("other"), ["notice"]);
  assert.deepEqual(templates.unmappedFor("mock"), []);
  assert.deepEqual(templates.unmappedFor("kavenegar"), ["otp", "notice"]);
});

test("rejects invalid definitions at definition time", () => {
  assert.throws(() => defineSmsTemplates([mockSmsDescriptor, mockSmsDescriptor], {}), /duplicate provider type "mock"/);
  assert.throws(define({ "Bad Name": { tokens: ["token"], providers: {} } }), /must be kebab-case/);
  assert.throws(define({ a: { tokens: [], providers: {} } }), /needs at least one token/);
  assert.throws(define({ a: { tokens: ["token", "token"], providers: {} } }), /repeats a token/);
  assert.throws(define({ a: { tokens: ["to ken"], providers: {} } }), /invalid token name/);
  assert.throws(define({ a: { tokens: ["token"], optional: ["x"], providers: {} } }), /optional but does not declare it/);
  assert.throws(define({ a: { tokens: ["token"], providers: { kavenegar: { pattern: "a" } } } }), /unknown provider type "kavenegar"/);
  assert.throws(define({ a: { tokens: ["token"], providers: { mock: { pattern: "a" } } } }), /invalid mock mapping/);
  assert.throws(define({ a: { tokens: ["bad"], providers: { other: { id: 1 } } } }), /does not fit other: token bad is not allowed/);
});

test("checkTokens fills optional tokens and refuses missing or unknown ones", () => {
  const notice = templates.get("notice");

  assert.deepEqual(checkTokens(notice, { token: "A" }), { token: "A", token10: "" });
  assert.deepEqual(checkTokens(notice, { token: 42, token10: null }), { token: "42", token10: "" });
  assert.throws(() => checkTokens(notice, {}), code("INVALID_TOKENS"));
  assert.throws(() => checkTokens(notice, { token: "  " }), code("INVALID_TOKENS"));
  assert.throws(() => checkTokens(notice, { token: "\u200c\u200b" }), code("INVALID_TOKENS"), "invisible characters only");
  assert.throws(() => checkTokens(notice, "token"), code("INVALID_TOKENS"));

  try {
    checkTokens(notice, { token: "A", extra: "x" });
    assert.fail("expected INVALID_TOKENS");
  } catch (error) {
    assert.deepEqual(error.details, { template: "notice", missing: [], unknown: ["extra"] });
  }
});

test("redactTokens hides every value", () => {
  assert.deepEqual(redactTokens({ token: "4821", token10: "" }), { token: "[redacted]", token10: "[redacted]" });
});

test("defineSmsTemplates rejects a non-positive ttlMs", () => {
  for (const ttlMs of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "60000"]) {
    assert.throws(define({ a: { tokens: ["token"], ttlMs, providers: { mock: { template: "a" } } } }), /ttlMs/, String(ttlMs));
  }
});

test("the effective ttl: ttlMs, else 10 minutes for a sensitive template, else none", () => {
  const set = defineSmsTemplates([mockSmsDescriptor], {
    explicit: { tokens: ["token"], ttlMs: 60_000, providers: { mock: { template: "a" } } },
    sensitive: { tokens: ["token"], sensitive: true, providers: { mock: { template: "b" } } },
    "sensitive-longer": { tokens: ["token"], sensitive: true, ttlMs: 30_000, providers: { mock: { template: "c" } } },
    plain: { tokens: ["token"], providers: { mock: { template: "d" } } },
  });

  assert.equal(set.get("explicit").ttlMs, 60_000);
  assert.equal(set.get("sensitive").ttlMs, 600_000);
  assert.equal(set.get("sensitive-longer").ttlMs, 30_000);
  assert.equal(set.get("plain").ttlMs, null);
});
