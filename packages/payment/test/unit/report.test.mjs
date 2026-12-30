import assert from "node:assert/strict";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { VerifyReportSchema } from "../../dist/index.js";
import { safeCallbackRef, safeReport, safeTaskResult } from "../../dist/server/report.js";

const amount = { amount: 1_000_000, unit: "IRR" };
const paid = { status: "paid", verifiedAmount: amount };
const cycle = {};

cycle.self = cycle;

/** Runs `read` on an answer with a fresh logger; `redact` is the one of the adapter. */
function run(read, answer, redact = (raw) => raw) {
  const log = createTestLogger({ level: "debug" });
  const adapter = { redact };
  const value = read(adapter, answer, log.logger, { attemptId: "7", provider: "mock" });

  return { value, entries: log.entries };
}

const report = (answer, redact) => run(safeReport, answer, redact);
const taskResult = (answer, redact) => run(safeTaskResult, answer, redact);

/** One error line that names the fields and quotes no value. */
function assertInvalid(entries, fields) {
  assert.equal(entries.length, 1);
  assert.equal(entries[0].event, "payment.provider.result_invalid");
  assert.equal(entries[0].level, "error");
  assert.deepEqual(entries[0].fields.toSorted(), fields.toSorted());
  assert.equal(entries[0].attemptId, "7");
  assert.equal("err" in entries[0], false);
}

test("a valid answer is reported as it is and logs nothing", () => {
  const answer = { ...paid, refNumber: "r", cardMasked: "6037-****", failureCode: "0", providerData: { a: [1, null] }, providerRef: { type: 1 } };
  const { value, entries } = report({ ...answer, extra: "ignored" });

  assert.deepEqual(value, answer);
  assert.equal(entries.length, 0);
  assert.deepEqual(report({ ...paid, refNumber: undefined, providerData: undefined, providerRef: undefined }), { value: paid, entries: [] });
});

test("a text field that holds a number becomes text", () => {
  const { value, entries } = report({ ...paid, refNumber: 123, failureCode: -5 });

  assert.deepEqual(value, { ...paid, refNumber: "123", failureCode: "-5" });
  assertInvalid(entries, ["refNumber", "failureCode"]);
});

test("a field that the contract refuses is left out", () => {
  const { value, entries } = report({ ...paid, refNumber: Number.NaN, cardMasked: null, failureCode: {}, providerRef: "secret-ref" });

  assert.deepEqual(value, paid);
  assertInvalid(entries, ["refNumber", "cardMasked", "failureCode", "providerRef"]);
  assert.equal(JSON.stringify(entries).includes("secret-ref"), false);

  for (const providerRef of [[], null, new Map(), cycle, { big: 1n }]) assert.deepEqual(report({ ...paid, providerRef }).value, paid);
  assert.deepEqual(report({ status: "pending", verifiedAmount: { amount: "5", unit: "IRR" } }).value, { status: "pending" });
});

test("text that a database refuses is left out", () => {
  // U+0000 and half of a surrogate pair: PostgreSQL takes neither in `jsonb`, and no U+0000 in `text`.
  for (const text of ["12\u0000", "\u0000", "a\ud800", "\udc00b"]) {
    const { value, entries } = report({ ...paid, refNumber: text, cardMasked: text, failureCode: text, providerData: { a: [text] }, providerRef: { a: text } });

    assert.deepEqual(value, paid);
    assertInvalid(entries, ["refNumber", "cardMasked", "failureCode", "providerData", "providerRef"]);
    assert.deepEqual(report({ ...paid, providerData: { [text]: 1 }, providerRef: { [text]: 1 } }).value, paid, "as a key");
    assert.deepEqual(taskResult({ status: "succeeded", refNumber: text, providerData: text }).value, { status: "succeeded" });
    assert.deepEqual(run((_adapter, ref, log, fields) => safeCallbackRef(ref, log, fields), { t: text, sale: "s" }).value, { sale: "s" });
  }

  // The same characters written out, a whole pair and other control characters are ordinary text.
  for (const text of ["\\u0000", "\\\\ud800", "\u{1f600}", "\u0001\n\"\\"]) {
    const answer = { ...paid, refNumber: text, providerData: { [text]: text }, providerRef: { a: { [text]: text } } };

    assert.deepEqual(report(answer), { value: answer, entries: [] });
  }
});

test("one bad reference does not take the others with it", () => {
  const { value, entries } = report({ ...paid, providerRef: { sale: "s", big: 1n, note: "\u0000", run: () => 1, none: undefined, type: 1 } });

  assert.deepEqual(value, { ...paid, providerRef: { sale: "s", type: 1 } });
  assertInvalid(entries, ["providerRef"]);
  assert.deepEqual(report({ ...paid, providerRef: { sale: "s", none: undefined } }), { value: { ...paid, providerRef: { sale: "s" } }, entries: [] });
});

test("provider data that cannot be redacted or sent is left out", () => {
  const providerData = { note: "provider-secret" };
  const redactors = {
    throws: () => {
      throw new Error("provider-secret");
    },
    cycle: () => cycle,
    bigint: () => ({ big: 1n }),
  };

  for (const [name, redact] of Object.entries(redactors)) {
    const { value, entries } = report({ ...paid, refNumber: "r", providerData }, redact);

    assert.deepEqual(value, { ...paid, refNumber: "r" }, name);
    assertInvalid(entries, ["providerData"]);
    assert.equal(JSON.stringify(entries).includes("provider-secret"), false, name);
  }
  // Raw data that is not sent as such: only what `redact` returns counts.
  assert.deepEqual(report({ ...paid, providerData: cycle }, () => ({ ok: true })).value, { ...paid, providerData: { ok: true } });
});

test("an answer without a usable status is no report", () => {
  for (const answer of [undefined, null, "paid", 5, {}, { status: "ok" }, { status: null }]) {
    assert.equal(report(answer).value, undefined, String(answer));
    assert.equal(taskResult(answer).value, undefined, String(answer));
  }
});

test("a success without a valid amount is asked again", () => {
  const amounts = [undefined, null, { amount: "5", unit: "IRR" }, { amount: 1.5, unit: "IRR" }, { amount: -1, unit: "IRR" }, { amount: 5, unit: "USD" }, 5];

  for (const status of ["paid", "already-verified"]) {
    for (const verifiedAmount of amounts) {
      const { value, entries } = report({ status, verifiedAmount, refNumber: "r", failureCode: "0" });

      assert.deepEqual(value, { status: "retryable", failureCode: "VERIFIED_AMOUNT_MISSING" });
      assert.deepEqual(entries.map((e) => [e.level, e.event, e.status]), [["error", "payment.provider.verified_amount_missing", status]]);
    }
  }
  assert.deepEqual(report({ status: "paid", providerRef: { type: 1 } }).value, {
    status: "retryable",
    failureCode: "VERIFIED_AMOUNT_MISSING",
    providerRef: { type: 1 },
  });
});

test("every report passes the contract", () => {
  const odd = [undefined, null, 5, "x", [], {}, { amount: 5, unit: "IRR" }, 1n, Symbol("s"), () => 1, new Date(), cycle];

  for (const status of VerifyReportSchema.shape.status.options) {
    for (const value of odd) {
      const answer = { status, verifiedAmount: value, refNumber: value, cardMasked: value, failureCode: value, providerData: value, providerRef: value };
      const made = report(answer).value;

      assert.equal(VerifyReportSchema.safeParse(made).success, true);
      JSON.stringify(made);
    }
  }
});

test("a task result keeps its status whatever else is wrong", () => {
  const redact = () => {
    throw new Error("no");
  };
  const { value, entries } = taskResult({ status: "succeeded", refNumber: 9, failureCode: null, providerData: { a: 1 } }, redact);

  assert.deepEqual(value, { status: "succeeded", refNumber: "9" });
  assertInvalid(entries, ["refNumber", "failureCode", "providerData"]);
  assert.deepEqual(taskResult({ status: "failed", failureCode: "NO", providerData: { a: 1 } }).value, { status: "failed", failureCode: "NO", providerData: { a: 1 } });
  assert.equal(taskResult({ status: "paid" }).value, undefined);
});
