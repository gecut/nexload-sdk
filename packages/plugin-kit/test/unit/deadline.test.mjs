import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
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

test("withDeadline aborts the signal with a TimeoutError at the deadline", async () => {
  let signal;

  await assert.rejects(
    withDeadline(
      20,
      (given) => {
        signal = given;

        return new Promise(() => {});
      },
      () => new OwnError("TIMEOUT"),
    ),
    { code: "TIMEOUT" },
  );
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason.name, "TimeoutError");
  assert.equal(isAbortLike(signal.reason), true);
});

test("withDeadline rejects with the onTimeout error when run rejects with the signal's reason", async () => {
  await assert.rejects(
    withDeadline(
      20,
      (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })),
      () => new OwnError("TIMEOUT"),
    ),
    { code: "TIMEOUT" },
  );
});

test("withDeadline leaves no timer after success, failure or a synchronous throw", async () => {
  const timers = () => process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;
  const before = timers();
  const onTimeout = () => new OwnError("TIMEOUT");
  let during;

  await withDeadline(
    60_000,
    async () => {
      during = timers();
    },
    onTimeout,
  );
  assert.equal(during, before + 1);
  assert.equal(timers(), before);

  await assert.rejects(
    withDeadline(
      60_000,
      async () => {
        throw new Error("inner");
      },
      onTimeout,
    ),
    /inner/,
  );
  assert.equal(timers(), before);

  await assert.rejects(
    withDeadline(
      60_000,
      () => {
        throw new Error("sync");
      },
      onTimeout,
    ),
    /sync/,
  );
  assert.equal(timers(), before);
});

test("withDeadline refuses a time that a timer cannot hold, without calling run", async () => {
  for (const ms of [Number.NaN, Number.POSITIVE_INFINITY, -5, 0, undefined, "20", 2 ** 31]) {
    let calls = 0;

    await assert.rejects(
      withDeadline(
        ms,
        async () => {
          calls += 1;
        },
        () => new OwnError("TIMEOUT"),
      ),
      { name: "RangeError", message: /between 0 and 2147483647/ },
      `ms: ${String(ms)}`,
    );
    assert.equal(calls, 0, `ms: ${String(ms)}`);
  }
});

test("withDeadline accepts the longest time a timer can hold", async () => {
  assert.equal(
    await withDeadline(
      2 ** 31 - 1,
      async () => "value",
      () => new OwnError("TIMEOUT"),
    ),
    "value",
  );
});

test("a rejection after the deadline is not an unhandled rejection", async (t) => {
  const seen = [];
  const onUnhandled = (error) => seen.push(error);

  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));
  await assert.rejects(
    withDeadline(
      10,
      () => new Promise((_, reject) => setTimeout(() => reject(new Error("late")), 30)),
      () => new OwnError("TIMEOUT"),
    ),
    { code: "TIMEOUT" },
  );
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(seen, []);
});

test("withDeadline ends with the reason of the outer signal", async () => {
  const outer = new AbortController();
  const reason = new Error("shutting down");
  let inner;
  const work = withDeadline(
    60_000,
    (signal) => {
      inner = signal;
      setTimeout(() => outer.abort(reason), 10);

      return new Promise(() => {});
    },
    () => new OwnError("TIMEOUT"),
    { signal: outer.signal },
  );

  await assert.rejects(work, (error) => error === reason);
  assert.equal(inner.aborted, true);
  assert.equal(inner.reason, reason);
});

test("withDeadline does not call run when the outer signal is already aborted", async () => {
  const before = new AbortController();
  const after = new AbortController();
  let calls = 0;
  const start = ({ signal }) =>
    withDeadline(
      60_000,
      async () => {
        calls += 1;
      },
      () => new OwnError("TIMEOUT"),
      { signal },
    );

  before.abort();
  await assert.rejects(start(before), { name: "AbortError" });

  // Aborted after the call, but before `run` had its turn.
  const work = start(after);

  after.abort();
  await assert.rejects(work, { name: "AbortError" });
  assert.equal(calls, 0);
});

test("withDeadline leaves no listener on the outer signal", async () => {
  const timers = () => process.getActiveResourcesInfo().filter((name) => name === "Timeout").length;
  const before = timers();
  const outer = new AbortController();
  const listeners = () => getEventListeners(outer.signal, "abort").length;
  const start = (ms, run) => withDeadline(ms, run, () => new OwnError("TIMEOUT"), { signal: outer.signal });
  let during;

  await start(60_000, async () => {
    during = listeners();
  });
  assert.equal(during, 1);
  assert.equal(listeners(), 0, "success");

  await assert.rejects(start(60_000, () => Promise.reject(new Error("inner"))), /inner/);
  assert.equal(listeners(), 0, "failure");

  await assert.rejects(start(10, () => new Promise(() => {})), { code: "TIMEOUT" });
  assert.equal(listeners(), 0, "timeout");

  await Promise.all(Array.from({ length: 1_000 }, () => start(60_000, async () => {})));
  assert.equal(listeners(), 0, "1000 calls");

  const hung = start(60_000, () => new Promise(() => {}));

  outer.abort();
  await assert.rejects(hung, { name: "AbortError" });
  assert.equal(listeners(), 0, "abort");
  assert.equal(timers(), before);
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
