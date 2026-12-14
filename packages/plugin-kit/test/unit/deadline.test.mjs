import assert from "node:assert/strict";
import test from "node:test";

import { SealError } from "@nexload-sdk/seal/open";

import { adapterErrorFields, createCmsCaller, isAbortLike, openCredentials, translateDefinedError, withDeadline } from "../../dist/api/index.js";

class OwnError extends Error {
  constructor(code, details) {
    super(code);
    this.name = "OwnError";
    this.code = code;
    this.details = details;
  }
}

test("withDeadline rejects with the onTimeout error when run ignores the signal", async () => {
  await assert.rejects(
    withDeadline(
      20,
      () => new Promise(() => {}),
      (ms) => new OwnError("TIMEOUT", { ms }),
    ),
    (error) => error instanceof OwnError && error.code === "TIMEOUT" && error.details.ms === 20,
  );
});

test("withDeadline resolves with the value of run before the deadline", async () => {
  assert.equal(
    await withDeadline(
      1_000,
      async () => "value",
      () => new OwnError("TIMEOUT"),
    ),
    "value",
  );
});

test("withDeadline passes a live signal and rejects with run's own error before the deadline", async () => {
  let signal;

  await assert.rejects(
    withDeadline(
      1_000,
      async (given) => {
        signal = given;
        throw new Error("inner");
      },
      () => new OwnError("TIMEOUT"),
    ),
    /inner/,
  );
  assert.equal(signal.aborted, false);
});

test("isAbortLike recognises TimeoutError and AbortError names only", () => {
  assert.equal(isAbortLike(AbortSignal.timeout(0).reason ?? new DOMException("x", "TimeoutError")), true);
  assert.equal(isAbortLike(new DOMException("x", "AbortError")), true);
  assert.equal(isAbortLike(new Error("x")), false);
  assert.equal(isAbortLike("TimeoutError"), false);
});

test("adapterErrorFields keeps the name and a short upper-case code only", () => {
  assert.deepEqual(adapterErrorFields(Object.assign(new TypeError("secret"), { code: "ECONNRESET" })), { name: "TypeError", code: "ECONNRESET" });
  assert.deepEqual(adapterErrorFields(Object.assign(new Error("secret"), { code: "has a secret: abc" })), { name: "Error" });
  assert.deepEqual(adapterErrorFields("text"), { name: "string" });
});

test("translateDefinedError builds an own error from a defined CMS error with a known code", () => {
  const known = { A_CODE: 1 };
  const make = (code, cause) => new OwnError(code, { cause });
  const isOwn = (error) => error instanceof OwnError;
  const defined = Object.assign(new Error("cms"), { code: "A_CODE", defined: true });
  const translated = translateDefinedError(defined, known, make, isOwn);

  assert.ok(translated instanceof OwnError);
  assert.equal(translated.code, "A_CODE");
  assert.equal(translated.details.cause, defined);

  for (const unchanged of [
    Object.assign(new Error("cms"), { code: "A_CODE" }),
    Object.assign(new Error("cms"), { code: "OTHER", defined: true }),
    Object.assign(new Error("cms"), { code: "toString", defined: true }),
    new OwnError("A_CODE"),
    "text",
  ]) {
    assert.equal(translateDefinedError(unchanged, known, make, isOwn), unchanged);
  }
});

test("createCmsCaller rethrows the translated error and returns the value", async () => {
  const callCms = createCmsCaller(() => new OwnError("TRANSLATED"));

  assert.equal(await callCms(Promise.resolve(7)), 7);
  await assert.rejects(callCms(Promise.reject(new Error("x"))), (error) => error instanceof OwnError && error.code === "TRANSLATED");
});

function openerOf(result) {
  return { open: async () => (result instanceof Error ? Promise.reject(result) : result) };
}

test("openCredentials returns schema-parsed credentials", async () => {
  const schema = { safeParse: (value) => ({ success: true, data: { ...value, parsed: true } }) };
  const result = await openCredentials({ opener: openerOf({ a: 1 }), schema, sealed: "x", fail: (code) => new OwnError(code) });

  assert.deepEqual(result, { a: 1, parsed: true });
});

test("openCredentials maps a missing seal, schema failure and seal errors without a cause", async () => {
  const fail = (code) => new OwnError(code);
  const schemaFails = { safeParse: () => ({ success: false, error: new Error("quotes the secret") }) };
  const schemaOk = { safeParse: (value) => ({ success: true, data: value }) };

  await assert.rejects(openCredentials({ opener: openerOf({}), schema: schemaOk, sealed: null, fail }), (error) => error.code === "INVALID_CREDENTIALS_MISSING");
  await assert.rejects(openCredentials({ opener: openerOf({}), schema: schemaFails, sealed: "x", fail }), (error) => error.code === "INVALID_CREDENTIALS_SCHEMA" && error.cause === undefined);

  for (const code of ["SEAL_KEY_UNKNOWN", "SEAL_INVALID"]) {
    await assert.rejects(openCredentials({ opener: openerOf(new SealError(code)), schema: schemaOk, sealed: "x", fail }), (error) => error.code === code && error.cause === undefined);
  }
});

test("openCredentials rethrows non-seal opener errors untouched", async () => {
  const boom = new Error("disk");

  await assert.rejects(openCredentials({ opener: openerOf(boom), schema: { safeParse: () => ({ success: true, data: {} }) }, sealed: "x", fail: (code) => new OwnError(code) }), (error) => error === boom);
});
