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
      expect: { status: "already-verified" },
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
