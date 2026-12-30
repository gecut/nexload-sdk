import assert from "node:assert/strict";
import test from "node:test";
import { money } from "@nexload-sdk/persian";
import { mockAdapter } from "../../dist/server/adapters/index.js";
import { PaymentError } from "../../dist/index.js";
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

/** Runs the suite and gives each test's error, or null when it passed, by the name after the adapter type. */
async function outcomes(options) {
  const runs = [];

  runAdapterContract((name, fn) => runs.push({ name: name.slice(name.indexOf(": ") + 2), fn }), options);

  const settled = await Promise.all(runs.map(async ({ name, fn }) => [name, await Promise.resolve().then(fn).then(() => null, (error) => error)]));

  return Object.fromEntries(settled);
}

const pem = "-----BEGIN PRIVATE KEY-----\nMIIB\"quoted\"\nQ0FG\n-----END PRIVATE KEY-----\n";
const redactTest = "redact leaks no credential value";

const redactOutcome = async (redact) => {
  const result = await outcomes({ adapter: { ...mockAdapter(), redact }, credentials: { merchant: pem }, fixtures: [] });

  assert.ok(redactTest in result);

  return result[redactTest];
};

test("contract suite finds a secret with line breaks wherever redact leaves it", async () => {
  const leaks = {
    unchanged: (raw) => raw,
    text: () => `the key is ${pem}`,
    "nested array": () => ({ sent: [[1, null], ["x", { key: pem }]] }),
    "object key": () => ({ keys: { [pem]: true } }),
    "raw body": () => ({ body: JSON.stringify({ key: pem }) }),
    toJSON: () => ({ key: { toJSON: () => pem } }),
    trimmed: () => ({ key: pem.trim() }),
  };

  for (const [name, redact] of Object.entries(leaks)) {
    const error = await redactOutcome(redact);

    assert.match(String(error?.message), /redact output contains a credential value/, name);
    assert.equal(error.message.includes("MIIB"), false, name);
  }
});

test("contract suite passes a redact that masks the secret or drops everything", async () => {
  assert.equal(await redactOutcome(mockAdapter().redact), null);
  assert.equal(await redactOutcome(() => "[redacted]"), null);
  assert.equal(await redactOutcome(() => undefined), null);
});

const throwing = (error) => ({
  ...mockAdapter(),
  request: async () => {
    throw error;
  },
});

const expectErrorOutcome = async (error, code) => {
  const result = await outcomes({
    adapter: throwing(error),
    credentials: { merchant: "m1" },
    fixtures: [{ name: "refused", call: "request", ctx: {}, expectError: { code } }],
  });

  assert.ok("refused" in result);

  return result.refused;
};

test("contract suite matches expectError with the code of any Error", async () => {
  const code = "INVALID_CREDENTIALS";

  assert.equal(await expectErrorOutcome(new PaymentError(code), code), null);
  assert.equal(await expectErrorOutcome(Object.assign(new Error("refused"), { code }), code), null);
  assert.equal(await expectErrorOutcome(Object.assign(new TypeError("refused"), { code: "provider-105" }), "provider-105"), null);
});

test("contract suite fails expectError when what was thrown has another code or none", async () => {
  const code = "INVALID_CREDENTIALS";
  const wrong = [
    [Object.assign(new Error("m1"), { code: "provider-105" }), /got provider-105$/],
    [new Error("m1"), /got an Error without a text code$/],
    [Object.assign(new Error("m1"), { code: 105 }), /got an Error without a text code$/],
    [{ code }, /got no Error$/],
    [code, /got no Error$/],
    [undefined, /got no Error$/],
  ];

  for (const [error, message] of wrong) assert.match(String((await expectErrorOutcome(error, code))?.message), message);
});

const answerOutcome = async (call, answer) => {
  const result = await outcomes({
    adapter: { ...mockAdapter(), [call]: async () => answer },
    credentials: { merchant: "m1" },
    fixtures: [{ name: "answer", call, ctx: { attempt: { id: "a1", authority: "mock-a1" } } }],
  });

  assert.ok("answer" in result);

  return result.answer;
};

test("contract suite fails a verify or inquiry answer that breaks the contract and names only the field", async () => {
  const paid = { status: "paid", verifiedAmount: money(1000, "IRR") };
  const broken = [
    [{ ...paid, cardMasked: null }, /cardMasked \(invalid_type\)/],
    [{ ...paid, refNumber: 987654 }, /refNumber \(invalid_type\)/],
    [{ status: "failed", failureCode: 987654 }, /failureCode \(invalid_type\)/],
    [{ ...paid, providerRef: [987654] }, /providerRef \(invalid_type\)/],
    [{ status: "status-987654" }, /status \(invalid_value\)/],
    [{ ...paid, verifiedAmount: { amount: -987654, unit: "IRR" } }, /verifiedAmount\.amount \(too_small\)/],
    [{ status: "pending", verifiedAmount: { amount: 987.654, unit: "IRR" } }, /verifiedAmount\.amount \(invalid_type\)/],
    [{ ...paid, cardMasked: null, refNumber: 987654 }, /refNumber \(invalid_type\), cardMasked \(invalid_type\)/],
    [undefined, /answer \(invalid_type\)/],
  ];

  for (const call of ["verify", "inquiry"]) {
    for (const [answer, message] of broken) {
      const error = await answerOutcome(call, answer);

      assert.match(String(error?.message), message, call);
      assert.doesNotMatch(error.message, /987/, call);
    }
    assert.match((await answerOutcome(call, { status: "paid" })).message, /paid result must carry verifiedAmount as Money/);
    assert.equal(await answerOutcome(call, { ...paid, refNumber: "5", cardMasked: undefined, providerData: null, providerRef: { sale: 1 } }), null);
    assert.equal(await answerOutcome(call, { status: "pending" }), null);
  }
});
