import assert from "node:assert/strict";
import test from "node:test";
import { money } from "@nexload-sdk/persian";
import { mockAdapter } from "../../dist/server/adapters/index.js";
import { runAdapterContract } from "../../dist/testing/index.js";
import { logger } from "@nexload-sdk/logger";

runAdapterContract(test, {
  adapter: mockAdapter(),
  credentials: { merchant: "m1" },
  fixtures: [
    {
      name: "request",
      call: "request",
      ctx: { attempt: { id: "a1" }, amount: money(1000, "IRR") },
      expect: { authority: "mock-a1", "redirect.method": "GET", "redirect.url": "https://mock.invalid/pay/mock-a1" },
    },
    {
      name: "verify paid",
      call: "verify",
      ctx: { attempt: { id: "a1", authority: "mock-a1" }, amount: money(1000, "IRR") },
      expect: { status: "paid", "verifiedAmount.amount": 1000 },
    },
    {
      name: "verify again is already-verified",
      call: "verify",
      ctx: { attempt: { id: "a1", authority: "mock-a1" }, amount: money(1000, "IRR") },
      expect: { status: "already-verified", "verifiedAmount.amount": 1000 },
    },
    {
      name: "parseCallback",
      call: "parseCallback",
      ctx: {},
      request: { url: "https://example.invalid/cb?authority=mock-a1&status=success" },
      expect: { authority: "mock-a1", outcomeHint: "success" },
    },
  ],
});

const ctxFor = (id, amount = 1000) => ({
  credentials: { merchant: "m1" },
  mode: "sandbox",
  attempt: { id, authority: `mock-${id}` },
  amount: money(amount, "IRR"),
  callbackUrl: "https://example.invalid/cb",
  fetch,
  signal: AbortSignal.timeout(1000),
  logger,
});

test("mock scenario mismatch returns amount minus one", async () => {
  const adapter = mockAdapter({ scenarios: { m: "mismatch" } });
  const r = await adapter.verify(ctxFor("m"));
  assert.equal(r.status, "paid");
  assert.equal(r.verifiedAmount.amount, 999);
});

test("mock scenarios failed, cancelled, pending", async () => {
  const adapter = mockAdapter({ scenarios: { f: "failed", c: "cancelled", p: "pending" } });
  assert.equal((await adapter.verify(ctxFor("f"))).status, "failed");
  assert.equal((await adapter.verify(ctxFor("c"))).status, "cancelled");
  assert.equal((await adapter.verify(ctxFor("p"))).status, "pending");
});

test("mock scenario timeout throws GATEWAY_TIMEOUT", async () => {
  const adapter = mockAdapter({ scenarios: { t: "timeout" } });
  await assert.rejects(adapter.verify(ctxFor("t")), (e) => e.code === "GATEWAY_TIMEOUT");
});

test("contract suite fails on unexpected http request", async () => {
  const results = [];
  const fakeTest = (name, fn) => results.push(Promise.resolve().then(fn).then(() => null, (e) => e));
  const adapter = mockAdapter();
  const bad = { ...adapter, request: async (ctx) => { await ctx.fetch("https://evil.invalid"); return adapter.request(ctx); } };
  runAdapterContract(fakeTest, { adapter: bad, credentials: { merchant: "m1" }, fixtures: [{ name: "x", call: "request", ctx: {}, expect: {} }] });
  const settled = await Promise.all(results);
  assert.ok(settled.some((e) => e && /Unexpected HTTP request/.test(e.message)));
});

runAdapterContract(test, {
  adapter: mockAdapter({ scenarios: { t1: "timeout" } }),
  credentials: { merchant: "m1" },
  fixtures: [
    {
      name: "verify timeout throws GATEWAY_TIMEOUT",
      call: "verify",
      ctx: { attempt: { id: "t1" } },
      expectError: { code: "GATEWAY_TIMEOUT" },
    },
  ],
});

test("contract suite fails expectError fixture when call resolves", async () => {
  const results = [];
  const fakeTest = (name, fn) => results.push(Promise.resolve().then(fn).then(() => ({ name, err: null }), (err) => ({ name, err })));
  runAdapterContract(fakeTest, {
    adapter: mockAdapter(),
    credentials: { merchant: "m1" },
    fixtures: [{ name: "resolves", call: "verify", ctx: { attempt: { id: "r1" } }, expectError: { code: "GATEWAY_TIMEOUT" } }],
  });
  const settled = await Promise.all(results);
  const f = settled.find((r) => r.name.endsWith("resolves"));
  assert.match(f.err.message, /call resolved/);
});

test("contract suite fails expectError fixture on wrong code", async () => {
  const results = [];
  const fakeTest = (name, fn) => results.push(Promise.resolve().then(fn).then(() => ({ name, err: null }), (err) => ({ name, err })));
  runAdapterContract(fakeTest, {
    adapter: mockAdapter({ scenarios: { w: "timeout" } }),
    credentials: { merchant: "m1" },
    fixtures: [{ name: "wrong", call: "verify", ctx: { attempt: { id: "w" } }, expectError: { code: "GATEWAY_ERROR" } }],
  });
  const f = (await Promise.all(results)).find((r) => r.name.endsWith("wrong"));
  assert.match(f.err.message, /got GATEWAY_TIMEOUT/);
});

test("contract suite fails a success verify without verifiedAmount", async () => {
  const results = [];
  const fakeTest = (name, fn) => results.push(Promise.resolve().then(fn).then(() => ({ name, err: null }), (err) => ({ name, err })));
  const base = mockAdapter();
  const bare = { ...base, descriptor: base.descriptor, verify: async () => ({ status: "already-verified" }) };
  runAdapterContract(fakeTest, {
    adapter: bare,
    credentials: { merchant: "m1" },
    fixtures: [{ name: "bare", call: "verify", ctx: { attempt: { id: "b1", authority: "mock-b1" } }, expect: { status: "already-verified" } }],
  });
  const f = (await Promise.all(results)).find((r) => r.name.endsWith("bare"));
  assert.match(f.err.message, /must carry verifiedAmount/);
});

for (const [kind, outcome] of [
  ["a result", { expect: { authority: "a" } }],
  ["an error", { expectError: { code: "GATEWAY_ERROR" } }],
]) {
  test(`runner reports an adapter that never answers when the fixture expects ${kind}`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });

    const results = [];
    let signal;
    const silent = {
      ...mockAdapter(),
      request: (given) => {
        signal = given.signal;

        return new Promise(() => {});
      },
    };

    runAdapterContract((name, fn) => results.push({ name, fn }), {
      adapter: silent,
      credentials: { merchant: "m1" },
      fixtures: [{ name: "silent", call: "request", ctx: {}, ...outcome }],
    });

    const pending = results.find((r) => r.name.endsWith(": silent")).fn();

    await new Promise(setImmediate);
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(5_000);
    await assert.rejects(pending, /did not answer within 5000 ms/);
    assert.equal(signal.reason.name, "TimeoutError");
  });
}

test("runner keeps the signal of the fixture", async () => {
  const results = [];
  const { signal } = new AbortController();
  let seen;
  const adapter = mockAdapter();
  const spy = {
    ...adapter,
    request: (given) => {
      seen = given.signal;

      return adapter.request(given);
    },
  };

  runAdapterContract((name, fn) => results.push({ name, fn }), {
    adapter: spy,
    credentials: { merchant: "m1" },
    fixtures: [{ name: "own signal", call: "request", ctx: { signal }, expect: {} }],
  });
  await results.find((r) => r.name.endsWith(": own signal")).fn();
  assert.equal(seen, signal);
});
