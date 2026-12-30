import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { setImmediate, setTimeout as sleep } from "node:timers/promises";
import test from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import { defineAdapter, mockDescriptor } from "../../dist/index.js";
import { cancelInvoice } from "../../dist/payload/index.js";
import { createPaymentServer } from "../../dist/server/index.js";

import { createServiceClient } from "./fixture.mjs";
import { money, setup } from "./verify-helpers.mjs";

const CALLBACK_URL = "https://api.example.test/payment/callback";
const RESULT_URL = "https://shop.example.test/payment/result";
const MAX_BODY = 65_536;
const MINUTE = 60_000;
const credentialsInput = { merchant: "merchant-secret-3310" };

const h = await setup();
const cms = createServiceClient(h.payload, h.serviceToken).payment;
const never = () => new Promise(() => {});

test.after(() => h.destroy());

/** Reads `authority` and every other query parameter except `status`, which are the provider's references. */
async function parseQuery(request) {
  const { status: _status, authority, ...rest } = Object.fromEntries(new URL(request.url).searchParams);
  const providerRef = "type" in rest ? { ...rest, type: Number(rest.type) } : rest;

  return { outcomeHint: "unknown", ...(authority ? { authority } : {}), ...(Object.keys(providerRef).length > 0 ? { providerRef } : {}) };
}

/**
 * A payment server on the real CMS whose adapter parts and CMS operations a test can replace. `calls` counts verify and
 * parse calls and keeps the input of each CMS call.
 */
function serverWith({ descriptor = {}, adapter = {}, operations = {}, ...options } = {}) {
  const calls = { verify: 0, parse: 0, inquiry: [], cms: [] };
  const log = createTestLogger({ level: "debug" });
  const parse = adapter.parseCallback ?? parseQuery;
  const verify = adapter.verify ?? (async (ctx) => ({ status: "paid", verifiedAmount: ctx.amount, refNumber: "r-1" }));
  const inquiry = adapter.inquiry ?? (async () => ({ status: "pending" }));
  const payment = Object.fromEntries(
    Object.keys(cms).map((name) => [
      name,
      (input, init) => {
        calls.cms.push({ name, input, signal: init?.signal });

        return (operations[name] ?? cms[name])(input, init);
      },
    ]),
  );
  const server = createPaymentServer({
    cms: { payment },
    sealPrivateKeys: [h.keys.privateKey],
    callbackUrl: CALLBACK_URL,
    resultUrl: RESULT_URL,
    adapters: [
      defineAdapter({ ...mockDescriptor, capabilities: { inquiry: true }, ...descriptor }, {
        request: never,
        redact: (raw) => raw,
        verify: (ctx) => ((calls.verify += 1), verify(ctx)),
        parseCallback: (request) => ((calls.parse += 1), parse(request)),
        inquiry: (ctx) => (calls.inquiry.push(ctx), inquiry(ctx)),
      }),
    ],
    logger: log.logger,
    adapterTimeoutMs: 200,
    ...options,
  });

  return {
    calls,
    server,
    events: (name) => log.entries.filter((entry) => entry.event === name),
    logs: log.entries,
    async callback(attemptId, query = {}, init) {
      const response = await server.handleCallback(attemptId, new Request(`${CALLBACK_URL}/${attemptId}?${new URLSearchParams(query)}`, init));

      assert.equal(response.status, 303);

      return Object.fromEntries([...new URL(response.headers.get("Location")).searchParams].filter(([name]) => name !== "attemptId"));
    },
  };
}

const redirected = (input) => h.redirected({ methodData: { credentialsInput }, ...input });
const statusOf = async (attemptId) => (await h.getAttempt(attemptId)).status;
const refsOf = async (attemptId) => (await h.getAttempt(attemptId)).providerRef;

test("a callback without an authority changes nothing", async () => {
  const { attemptId, authority } = await redirected();
  const s = serverWith();

  assert.deepEqual(await s.callback(attemptId, { status: "success", tracking: "t" }), { status: "pending" });
  assert.equal(await statusOf(attemptId), "redirected");
  assert.equal((await refsOf(attemptId)) ?? null, null);
  assert.equal(s.calls.verify, 0);
  assert.deepEqual(s.calls.cms.map(({ name, input }) => [name, input]), [["beginVerify", { attemptId, peek: true }]]);

  const [warning, ...more] = s.logs.filter((entry) => entry.level === "warn");

  assert.equal(warning.event, "payment.callback.authority_missing");
  assert.equal(more.length, 0);
  assert.equal(JSON.stringify(s.logs).includes(authority), false);

  // An adapter that says null or "" has no authority either.
  for (const value of [null, ""]) {
    const odd = serverWith({ adapter: { parseCallback: async () => ({ authority: value, outcomeHint: "unknown" }) } });

    assert.deepEqual(await odd.callback(attemptId), { status: "pending" });
    assert.equal(odd.calls.verify, 0);
  }
  assert.equal(await statusOf(attemptId), "redirected");

  // The customer is not locked out: the right callback still pays.
  assert.deepEqual(await s.callback(attemptId, { authority }), { status: "paid" });
});

test("a descriptor can declare that its provider sends no authority", async () => {
  const none = { descriptor: { callbackAuthority: "none" } };
  const first = await redirected();
  const s = serverWith(none);

  assert.deepEqual(await s.callback(first.attemptId, { tracking: "t" }), { status: "paid" });
  assert.equal((await refsOf(first.attemptId)) ?? null, null, "references of an unproven callback are not stored");
  assert.equal(s.events("payment.callback.authority_missing").length, 0);

  // A wrong authority is refused there too.
  const second = await redirected();

  assert.deepEqual(await s.callback(second.attemptId, { authority: "other" }), { status: "error" });
  assert.equal(await statusOf(second.attemptId), "redirected");
});

test("callback references survive a verify that does not finish", async () => {
  const unfinished = {
    throws: () => Promise.reject(new Error("down")),
    "times out": never,
    pending: async () => ({ status: "pending" }),
    "has no usable answer": async () => undefined,
    "sends no amount": async () => ({ status: "paid" }),
  };

  for (const [name, verify] of Object.entries(unfinished)) {
    const { attemptId, authority } = await redirected({ providerRef: { type: 1 } });
    const s = serverWith({ adapter: { verify } });

    assert.deepEqual(await s.callback(attemptId, { authority, type: "9", tracking: "t" }), { status: "pending" }, name);
    assert.equal(await statusOf(attemptId), "verifying", name);
    assert.deepEqual(await refsOf(attemptId), { type: 1, tracking: "t" }, name);

    await h.age(attemptId, 2 * MINUTE);
    await s.server.worker({ intervalMs: 3_600_000 }).tick();

    const asked = s.calls.inquiry.find((ctx) => ctx.attempt.id === attemptId);

    assert.deepEqual(asked.attempt.providerRef, { type: 1, tracking: "t" }, name);
  }
});

test("callback references are kept under those of the answer, and only with the right authority", async () => {
  const { attemptId, authority } = await redirected({ providerRef: { type: 1 } });
  const s = serverWith({ adapter: { verify: async (ctx) => ({ status: "paid", verifiedAmount: ctx.amount, providerRef: { tracking: "answer", type: 2 } }) } });

  for (const query of [{ authority: "other", tracking: "x" }, { tracking: "x" }]) await s.callback(attemptId, query);
  assert.deepEqual(await refsOf(attemptId), { type: 1 });
  assert.equal(await statusOf(attemptId), "redirected");

  assert.deepEqual(await s.callback(attemptId, { authority, tracking: "callback", sale: "s" }), { status: "paid" });
  assert.deepEqual(await refsOf(attemptId), { type: 2, tracking: "answer", sale: "s" });
});

test("a callback reference never replaces one that was stored while verify ran", async () => {
  const { attemptId, authority } = await redirected();
  const verify = async () => {
    await h.record(attemptId, { status: "pending", providerRef: { tracking: "provider" } });
    throw new Error("down");
  };

  assert.deepEqual(await serverWith({ adapter: { verify } }).callback(attemptId, { authority, tracking: "callback", sale: "s" }), { status: "pending" });
  assert.deepEqual(await refsOf(attemptId), { tracking: "provider", sale: "s" });

  // On a paid attempt too, and what the answer says goes above what the callback said.
  const report = { status: "paid", verifiedAmount: money(1_000_000), providerRef: { type: "answer" } };

  await h.record(attemptId, report, { callbackRef: { tracking: "callback", type: "callback" } });
  await h.record(attemptId, report, { callbackRef: { type: "callback", late: "l" } });
  assert.deepEqual(await refsOf(attemptId), { tracking: "provider", sale: "s", type: "answer", late: "l" });
});

test("a callback whose credentials cannot be opened keeps its references", async () => {
  const { attemptId, authority } = await redirected();
  const s = serverWith({
    operations: { beginVerify: async (input, init) => ({ ...(await cms.beginVerify(input, init)), sealedCredentials: null }) },
  });

  assert.deepEqual(await s.callback(attemptId, { authority, tracking: "t" }), { status: "pending" });
  assert.equal(s.calls.verify, 0);
  assert.deepEqual(await refsOf(attemptId), { tracking: "t" });
});

test("a callback answer of an adapter that is no object, or has unusable references, does no harm", async () => {
  const { attemptId, authority } = await redirected();

  assert.deepEqual(await serverWith({ adapter: { parseCallback: async () => undefined } }).callback(attemptId), { status: "error" });
  assert.equal(await statusOf(attemptId), "redirected");

  const s = serverWith({ adapter: { parseCallback: async () => ({ authority, outcomeHint: "success", providerRef: { big: 1n } }) } });

  assert.deepEqual(await s.callback(attemptId), { status: "paid" });
  assert.equal((await refsOf(attemptId)) ?? null, null);
  assert.deepEqual(s.events("payment.provider.result_invalid").map((entry) => entry.fields), [["callback.providerRef"]]);
});

test("a parser that never answers ends at the deadline", async () => {
  const { attemptId } = await redirected();
  const s = serverWith({ adapter: { parseCallback: never } });
  const startedAt = Date.now();

  assert.deepEqual(await s.callback(attemptId), { status: "pending" });
  assert.ok(Date.now() - startedAt < 2_000);
  assert.equal(await statusOf(attemptId), "redirected");
  assert.equal(s.events("payment.callback.parse_failed")[0].error.code, "GATEWAY_TIMEOUT");
});

/** A POST body of `chunks`, which stays open when `hang` is set. `cancelled` tells whether the reader gave it up. */
function streamed(chunks, { hang = false } = {}) {
  const state = { cancelled: false, sent: 0 };
  const body = new ReadableStream({
    pull(controller) {
      const chunk = chunks[state.sent];

      if (chunk) {
        state.sent += 1;
        controller.enqueue(chunk);
      } else if (hang) {
        return never();
      } else {
        controller.close();
      }

      return undefined;
    },
    cancel() {
      state.cancelled = true;
    },
  });

  return { state, init: { method: "POST", body, duplex: "half" } };
}

test("a body that never ends ends at the deadline", async () => {
  const { attemptId } = await redirected();
  const s = serverWith();
  const { state, init } = streamed([new Uint8Array(10)], { hang: true });

  assert.deepEqual(await s.callback(attemptId, {}, init), { status: "pending" });
  assert.equal(state.cancelled, true);
  assert.equal(s.calls.parse, 0);
  assert.equal(await statusOf(attemptId), "redirected");
});

test("a body over 64 KiB is refused", async () => {
  const { attemptId, authority } = await redirected();
  const s = serverWith();
  const declared = streamed([new Uint8Array(10)]);
  const counted = streamed(Array.from({ length: 100 }, () => new Uint8Array(16_384)));
  const oneMore = { method: "POST", body: "a".repeat(MAX_BODY + 1) };

  assert.deepEqual(await s.callback(attemptId, { authority }, { ...declared.init, headers: { "content-length": String(MAX_BODY + 1) } }), { status: "error" });
  assert.equal(declared.state.cancelled, true);
  assert.deepEqual(await s.callback(attemptId, { authority }, counted.init), { status: "error" });
  assert.equal(counted.state.cancelled, true);
  assert.ok(counted.state.sent <= 7, `read ${counted.state.sent} chunks`);
  assert.deepEqual(await s.callback(attemptId, { authority }, oneMore), { status: "error" });

  assert.equal(s.calls.parse, 0);
  assert.equal(await statusOf(attemptId), "redirected");
  assert.deepEqual(s.events("payment.callback.parse_failed").map((entry) => entry.error.code), Array(3).fill("CALLBACK_BODY_TOO_LARGE"));
});

test("a body that a Node host streams can be given up while a chunk is on its way", async () => {
  const { attemptId, authority } = await redirected();
  const s = serverWith();
  // As a host makes it from a Node request. It has the next chunk ready when the one that is too much has been read.
  const nodeBody = (hang) => {
    const source = new Readable({ read() {} });

    for (let n = 0; n < 6; n += 1) source.push(Buffer.alloc(hang ? 1_000 : 40_000));
    if (!hang) source.push(null);

    return { method: "POST", body: Readable.toWeb(source), duplex: "half" };
  };

  // A chunk that arrives in a cancelled stream is an uncaught error, which fails this test.
  assert.deepEqual(await s.callback(attemptId, { authority }, nodeBody()), { status: "error" });
  assert.deepEqual(await s.callback(attemptId, { authority }, { ...nodeBody(), headers: { "content-length": "240000" } }), { status: "error" });
  assert.deepEqual(await s.callback(attemptId, { authority }, nodeBody(true)), { status: "pending" });
  await setImmediate();
  assert.equal(await statusOf(attemptId), "redirected");
});

test("a body of 64 KiB arrives whole", async () => {
  const { attemptId, authority } = await redirected();
  const contentType = "application/x-www-form-urlencoded; charset=utf-8";
  const seen = [];
  const s = serverWith({
    adapter: {
      parseCallback: async (request) => {
        seen.push({ url: request.url, method: request.method, contentType: request.headers.get("content-type"), body: request.method === "GET" ? null : await request.text() });

        return { authority: "other", outcomeHint: "unknown" };
      },
    },
  });
  const body = `Token=${authority}&pad=`.padEnd(MAX_BODY, "x");

  await s.callback(attemptId, { a: "1" }, { method: "POST", body, headers: { "content-type": contentType } });
  assert.deepEqual(seen.pop(), { url: `${CALLBACK_URL}/${attemptId}?a=1`, method: "POST", contentType, body });

  // Chunks that split a character.
  const bytes = new TextEncoder().encode("نام=علی");
  const split = streamed([bytes.slice(0, 3), bytes.slice(3)]);

  await s.callback(attemptId, {}, split.init);
  assert.equal(seen.pop().body, "نام=علی");

  await s.callback(attemptId, {}, { method: "POST", body: "", headers: { "content-type": contentType } });
  assert.equal(seen.pop().body, "");
  await s.callback(attemptId);
  assert.equal(seen.pop().method, "GET");
});

test("a request whose body the host has read already reaches the adapter", async () => {
  const { attemptId, authority } = await redirected();
  const s = serverWith();
  const request = new Request(`${CALLBACK_URL}/${attemptId}?authority=${authority}`, { method: "POST", body: "a=1" });

  await request.text();

  const response = await s.server.handleCallback(attemptId, request);

  assert.equal(new URL(response.headers.get("Location")).searchParams.get("status"), "paid");
});

test("a late success says so", async () => {
  const late = { status: "paid", late: "1" };
  const s = serverWith();
  const cancelled = await redirected();

  await cancelInvoice(await h.req(), cancelled.invoiceId);
  assert.deepEqual(await s.callback(cancelled.attemptId, { authority: cancelled.authority }), late);
  assert.deepEqual(await s.callback(cancelled.attemptId, { authority: cancelled.authority }), late, "repeated");

  const expired = await redirected();

  await h.setColumns("payment-invoices", expired.invoiceId, { expiresAt: new Date(Date.now() - MINUTE).toISOString() });
  assert.deepEqual(await s.callback(expired.attemptId, { authority: expired.authority }), late);
  assert.deepEqual(await s.callback(expired.attemptId, { authority: expired.authority }), late, "repeated");

  // Two attempts on one invoice: the first to pay is the payment of the invoice.
  const first = await redirected();
  const second = await h.replay({ ...first, idempotencyKey: `${first.idempotencyKey}-second` });

  await h.attach(second.attemptId);
  assert.deepEqual(await s.callback(first.attemptId, { authority: first.authority }), { status: "paid" });
  assert.deepEqual(await s.callback(second.attemptId, { authority: `AUTH-${second.attemptId}` }), late);
  assert.deepEqual(await s.callback(second.attemptId, { authority: `AUTH-${second.attemptId}` }), late, "repeated");
  assert.deepEqual(await s.callback(first.attemptId, { authority: first.authority }), { status: "paid" }, "a normal payment stays normal");
});

test("CMS sends `late` only for a late payment", async () => {
  const report = { status: "paid", verifiedAmount: money(1_000_000) };
  const normal = await redirected();

  assert.equal("late" in (await h.record(normal.attemptId, { status: "pending" })), false);
  assert.equal("late" in (await h.record(normal.attemptId, report)), false);
  assert.equal("late" in (await h.record(normal.attemptId, report)), false);
  assert.equal("late" in (await h.begin(normal.attemptId)), false);

  const late = await redirected();

  await cancelInvoice(await h.req(), late.invoiceId);
  assert.equal((await h.record(late.attemptId, report)).late, true);
  assert.equal((await h.record(late.attemptId, report)).late, true);
  assert.equal((await h.begin(late.attemptId)).late, true);

  // A version that ran without adapter transactions could stop between the claim of the attempt and the update of its invoice.
  const halfway = await redirected();

  await h.setColumns("payment-attempts", halfway.attemptId, { status: "paid" });
  assert.equal("late" in (await h.begin(halfway.attemptId)), false);
});

test("a CMS that does not answer after a confirmed payment gives pending", async () => {
  for (const name of ["recordVerification", "beginVerify"]) {
    const { attemptId, authority } = await redirected();
    const s = serverWith({ cmsTimeoutMs: 400, operations: { [name]: never } });
    const startedAt = Date.now();

    assert.deepEqual(await s.callback(attemptId, { authority }), { status: "pending" }, name);
    assert.ok(Date.now() - startedAt < 2_000, name);

    const call = s.calls.cms.at(-1);

    assert.equal(call.name, name);
    assert.equal(call.signal.aborted, true, name);
    assert.equal(s.calls.verify, name === "recordVerification" ? 1 : 0);
  }
});

test("a move to verifying that CMS answers too late gives pending", async () => {
  const { attemptId, authority } = await redirected();
  const beginVerify = async (input, init) => {
    const answer = await cms.beginVerify(input, { ...init, signal: undefined });

    if (input.peek !== true) await sleep(5_000, undefined, { ref: false });

    return answer;
  };
  const s = serverWith({ cmsTimeoutMs: 1_000, operations: { beginVerify } });

  assert.deepEqual(await s.callback(attemptId, { authority }), { status: "pending" });
  assert.equal(await statusOf(attemptId), "verifying");
  // The customer who reloads the page finishes the payment.
  assert.deepEqual(await serverWith().callback(attemptId, { authority }), { status: "paid" });
});

test("an invalid answer of the provider is recorded without the bad field", async () => {
  const { attemptId, authority, invoiceId } = await redirected();
  const s = serverWith({ adapter: { verify: async (ctx) => ({ status: "paid", verifiedAmount: ctx.amount, cardMasked: null, refNumber: 5, providerData: { a: 1n } }) } });

  assert.deepEqual(await s.callback(attemptId, { authority }), { status: "paid" });
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");

  const [row] = await h.find("payment-verifications", { attempt: { equals: attemptId } });

  assert.equal(row.refNumber, "5");
  assert.equal(row.cardMasked ?? null, null);
  assert.deepEqual(s.events("payment.provider.result_invalid").map((entry) => entry.fields), [["refNumber", "cardMasked", "providerData"]]);
});

test("text that a database refuses does not keep a confirmed payment from being recorded", async () => {
  const bad = "12\u0000";
  const { attemptId, authority, invoiceId } = await redirected();
  const s = serverWith({
    adapter: { verify: async (ctx) => ({ status: "paid", verifiedAmount: ctx.amount, refNumber: bad, providerData: { bad }, providerRef: { bad, sale: "s" } }) },
  });

  assert.deepEqual(await s.callback(attemptId, { authority, t: bad, half: "\ud800", kept: "k" }), { status: "paid" });
  assert.equal((await h.getInvoice(invoiceId)).status, "paid");
  assert.deepEqual(await refsOf(attemptId), { sale: "s", half: "\ufffd", kept: "k" });
  assert.deepEqual(s.events("payment.provider.result_invalid").map((entry) => entry.fields), [["callback.providerRef"], ["providerRef", "refNumber", "providerData"]]);
});
