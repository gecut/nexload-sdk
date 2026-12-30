import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createOperationsClient } from "../../dist/client/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { toResult } from "../../dist/errors/index.js";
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
