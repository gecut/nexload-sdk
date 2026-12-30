import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { createCmsCaller } from "../../dist/api/index.js";

class OwnError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.name = "OwnError";
    this.code = code;
  }
}

const never = () => new Promise(() => {});
const translate = (error) => new OwnError("TRANSLATED", error);
const deadline = (timeoutMs) => ({ timeoutMs, onTimeout: (ms) => Object.assign(new OwnError("CMS_TIMEOUT"), { ms }) });
const timedOut = (error) => error instanceof OwnError && error.code === "CMS_TIMEOUT" && error.ms === 20;

test("a CMS call that never settles ends at the deadline", async () => {
  const callCms = createCmsCaller(translate, deadline(20));
  let signal;

  await assert.rejects(callCms(never()), timedOut);
  await assert.rejects(
    callCms((given) => {
      signal = given;
      assert.equal(given.aborted, false);

      return never();
    }),
    timedOut,
  );
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason.name, "TimeoutError");
});

test("a request that ends because of the abort still reports the deadline", async () => {
  const callCms = createCmsCaller(translate, deadline(20));
  const request = (signal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));

  await assert.rejects(callCms(request), timedOut);
});

test("a CMS call that settles before the deadline keeps its value and its signal", async () => {
  const callCms = createCmsCaller(translate, deadline(20));
  let signal;

  assert.equal(await callCms(Promise.resolve(7)), 7);
  assert.equal(
    await callCms(async (given) => {
      signal = given;

      return 8;
    }),
    8,
  );
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(signal.aborted, false);
});

test("without options a call has no deadline", async (t) => {
  const timers = t.mock.method(globalThis, "setTimeout");
  const callCms = createCmsCaller(translate);
  let signal;

  assert.equal(await callCms(Promise.resolve(7)), 7);
  assert.equal(
    await callCms(async (given) => {
      signal = given;

      return 8;
    }),
    8,
  );
  assert.ok(signal instanceof AbortSignal);
  assert.equal(signal.aborted, false);
  assert.equal(timers.mock.callCount(), 0);
});

test("the error of a call goes through toError in both forms", async () => {
  for (const options of [undefined, deadline(1_000)]) {
    const callCms = createCmsCaller(translate, options);
    const cause = new Error("inner");
    const translated = (error) => error instanceof OwnError && error.code === "TRANSLATED" && error.cause === cause;

    await assert.rejects(callCms(Promise.reject(cause)), translated);
    await assert.rejects(
      callCms(async () => {
        throw cause;
      }),
      translated,
    );
    // A function that throws at once rejects the call, it does not throw into the caller.
    const call = callCms(() => {
      throw cause;
    });

    await assert.rejects(call, translated);
  }
});

test("a late rejection after the deadline is handled", async (t) => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);

  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));

  const callCms = createCmsCaller(translate, deadline(20));

  for (const form of ["promise", "function"]) {
    const late = Promise.withResolvers();

    await assert.rejects(callCms(form === "promise" ? late.promise : () => late.promise), timedOut);
    late.reject(new Error("late"));
    await nextTurn();
    await nextTurn();
  }

  assert.deepEqual(unhandled, []);
});

test("a wrong timeoutMs fails when the caller is created", () => {
  for (const timeoutMs of [Number.NaN, 0, -1, Number.POSITIVE_INFINITY, 2 ** 31, undefined]) {
    assert.throws(() => createCmsCaller(translate, deadline(timeoutMs)), (error) => error instanceof RangeError && /^timeoutMs /.test(error.message), String(timeoutMs));
  }
});

test("a caller keeps the deadline it was created with", async () => {
  const options = deadline(20);
  const callCms = createCmsCaller(translate, options);

  options.timeoutMs = Number.NaN;
  await assert.rejects(callCms(never()), timedOut);
});
