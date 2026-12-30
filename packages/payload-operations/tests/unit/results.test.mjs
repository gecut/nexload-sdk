import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createOperationsClient } from "../../dist/client/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { isCMSOperationError, safe, toResult } from "../../dist/errors/index.js";
import { toResult as rootToResult } from "../../dist/index.js";
import { isTimeoutError, timeoutPlugin } from "../../dist/plugins/timeout/index.js";

const operations = defineCMSOperations({
  buy: operation({
    errors: {
      CLOSED: { message: "The shop is closed", status: 409 },
      OUT_OF_STOCK: { data: z.object({ available: z.number() }), message: "Out of stock", status: 409 },
    },
    input: z.void(),
    output: z.object({ id: z.string() }),
  }),
});

/** Calls `buy` with `respond` as the server. */
function buy(respond, plugins = []) {
  return createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: async (url, init) => respond(init),
    operations,
    plugins,
  }).buy();
}

function failWith(envelope) {
  return buy(() => Response.json(envelope, { status: envelope.status }));
}

const outOfStock = { code: "OUT_OF_STOCK", data: { available: 3 }, defined: true, message: "Out of stock", status: 409 };

test("toResult turns a defined error into plain data", async () => {
  const result = await toResult(failWith(outOfStock));

  assert.deepEqual(result, {
    error: { code: "OUT_OF_STOCK", data: { available: 3 }, message: "Out of stock", status: 409 },
    ok: false,
  });
  assert.equal(Object.getPrototypeOf(result), Object.prototype);
  assert.equal(Object.getPrototypeOf(result.error), Object.prototype);
  // Only these keys, symbols included: no cause, no stack, no brand.
  assert.deepEqual(Reflect.ownKeys(result.error).sort(), ["code", "data", "message", "status"]);
  assert.deepEqual(structuredClone(result), result);
});

test("toResult keeps a defined error without data", async () => {
  const result = await toResult(failWith({ code: "CLOSED", defined: true, message: "The shop is closed", status: 409 }));

  assert.deepEqual(result, {
    error: { code: "CLOSED", data: undefined, message: "The shop is closed", status: 409 },
    ok: false,
  });
});

test("toResult returns data unchanged", async () => {
  const data = { id: "1" };
  const result = await toResult(Promise.resolve(data));

  assert.deepEqual(result, { data, ok: true });
  assert.equal(result.data, data);
  assert.deepEqual(await toResult(Promise.resolve(undefined)), { data: undefined, ok: true });
});

test("toResult rejects with every other error, so that a cache never stores an outage", async () => {
  const outages = {
    "a proxy's 503": () => buy(() => new Response("<html></html>", { status: 503 })),
    "a timeout": () => buy(({ signal }) => new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    }), [timeoutPlugin({ timeout: 5 })]),
    "a network failure": () => buy(() => {
      throw new TypeError("fetch failed");
    }),
    "an undeclared NOT_FOUND": () => failWith({ code: "NOT_FOUND", defined: false, message: "Not Found", status: 404 }),
  };

  for (const [name, call] of Object.entries(outages)) {
    const promise = call();
    const [direct, throughResult] = await Promise.allSettled([promise, toResult(promise)]);

    assert.equal(direct.status, "rejected", name);
    assert.equal(throughResult.status, "rejected", name);
    assert.equal(throughResult.reason, direct.reason, name);
    assert.equal(isTimeoutError(direct.reason), name === "a timeout", name);
  }
});

test("the root exports the same toResult", () => {
  assert.equal(rootToResult, toResult);
});

test("safe returns its three tuples", async () => {
  assert.deepEqual(await safe(buy(() => Response.json({ id: "1" }))), [null, { id: "1" }, false]);

  const [definedError, noData, isDefined] = await safe(failWith(outOfStock));

  assert.equal(isCMSOperationError(definedError), true);
  assert.deepEqual([definedError.code, definedError.data], ["OUT_OF_STOCK", { available: 3 }]);
  assert.deepEqual([noData, isDefined], [undefined, true]);

  const failure = new TypeError("fetch failed");

  assert.deepEqual(await safe(Promise.reject(failure)), [failure, undefined, false]);
});

/** An error as Next.js throws it to steer a render. */
function controlFlowError(digest) {
  return Object.assign(new Error("control flow"), { digest });
}

const controlFlowDigests = [
  "NEXT_REDIRECT;replace;/login;307;",
  "NEXT_HTTP_ERROR_FALLBACK;404",
  "NEXT_PRERENDER_INTERRUPTED",
  "DYNAMIC_SERVER_USAGE",
  "BAILOUT_TO_CLIENT_SIDE_RENDERING",
  "HANGING_PROMISE_REJECTION",
];

/** A response whose body breaks with `error`. */
function brokenResponse(error, status = 200) {
  return new Response(new ReadableStream({
    pull(controller) {
      controller.error(error);
    },
  }), { status });
}

for (const digest of controlFlowDigests) {
  test(`safe and the client let control-flow errors of Next.js pass: ${digest}`, async () => {
    const error = controlFlowError(digest);
    const isSame = (thrown) => thrown === error;

    await assert.rejects(safe(Promise.reject(error)), isSame);
    await assert.rejects(toResult(Promise.reject(error)), isSame);
    await assert.rejects(buy(() => Promise.reject(error)), isSame);
    await assert.rejects(buy(() => brokenResponse(error)), isSame);
    await assert.rejects(buy(() => brokenResponse(error, 503)), isSame);
  });
}

test("a control-flow error after the deadline is not turned into a timeout", async () => {
  const error = controlFlowError("HANGING_PROMISE_REJECTION");
  const call = buy(({ signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(error));
  }), [timeoutPlugin({ timeout: 5 })]);

  await assert.rejects(call, (thrown) => thrown === error);
});

for (const [name, thrown] of [
  ["a numeric digest", controlFlowError("3181845999")],
  ["a digest that is not a string", controlFlowError(404)],
  ["a digest that only contains a name", controlFlowError("MY_NEXT_REDIRECT")],
  ["no digest", new Error("failed")],
  ["null", null],
  ["undefined", undefined],
  ["a string", "NEXT_REDIRECT"],
]) {
  test(`every other error is an ordinary one: ${name}`, async () => {
    assert.deepEqual(await safe(Promise.reject(thrown)), [thrown, undefined, false]);
    await assert.rejects(buy(() => brokenResponse(thrown)), (error) => error.code === "INTERNAL_SERVER_ERROR");
  });
}
