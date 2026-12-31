import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import { createLocalReq } from "payload";

import { createSealer } from "@nexload-sdk/seal";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import { mockDescriptor, PAYMENT_SEAL_PURPOSE, snapppayDescriptor, zibalDescriptor } from "../../dist/index.js";
import { mockAdapter, zibalAdapter } from "../../dist/server/adapters/index.js";
import { createPaymentServer } from "../../dist/server/index.js";

import { callEndpoint, createServiceClient } from "./fixture.mjs";
import { setup } from "./verify-helpers.mjs";

/** What API answers. A test replaces it. */
let api = async () => new Response(null, { status: 404 });
const received = [];
const http = createServer(async (incoming, outgoing) => {
  const chunks = [];

  for await (const chunk of incoming) chunks.push(chunk);

  const body = Buffer.concat(chunks);

  received.push({ url: incoming.url, authorization: incoming.headers.authorization, body: body.toString() });

  const response = await api(new Request(`http://api.test${incoming.url}`, { method: incoming.method, headers: incoming.headers, body }));

  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
});

await new Promise((resolve) => {
  http.listen(0, "127.0.0.1", resolve);
});

const url = `http://127.0.0.1:${http.address().port}/payment/connection-test`;
const h = await setup({ methodTypes: [mockDescriptor, zibalDescriptor, snapppayDescriptor], pluginOptions: { connectionTest: { url } } });

test.after(async () => {
  http.closeAllConnections();
  http.close();
  await h.destroy();
});

const MERCHANT = "merchant-secret-4411";
const log = createTestLogger({ level: "debug" });
/** The `result` that Zibal answers with, or an error that it fails with. */
let zibalResult = 100;
const asked = [];

const serverWith = (options = {}) =>
  createPaymentServer({
    cms: createServiceClient(h.payload, h.serviceToken),
    sealPrivateKeys: [h.keys.privateKey],
    callbackUrl: "https://api.example.test/payment/callback",
    resultUrl: "https://shop.example.test/payment/result",
    adapters: [mockAdapter(), zibalAdapter],
    logger: log.logger,
    serviceToken: h.serviceToken,
    fetch: async (_url, init) => {
      asked.push(JSON.parse(init.body));
      if (zibalResult instanceof Error) throw zibalResult;

      return Response.json({ result: zibalResult, trackId: 1 });
    },
    ...options,
  });
const server = serverWith();
const useApi = (target = server) => {
  api = (request) => target.handleConnectionTest(request);
};
const sealer = createSealer({ publicKey: h.keys.publicKey, purpose: PAYMENT_SEAL_PURPOSE });
const seal = (merchant = MERCHANT) => sealer.seal({ merchant });

async function click(body, user = h.admin) {
  const headers = { "Content-Type": "application/json", ...(user ? { Authorization: `JWT ${await h.login(user)}` } : {}) };
  const response = await callEndpoint(h.payload, "http://localhost:3000/api/payment-methods/test-connection", { method: "POST", headers, body: JSON.stringify(body) });

  return { status: response.status, body: await response.json() };
}

test("credentials of the form are tested before the method is saved", async () => {
  useApi();
  zibalResult = 100;
  received.length = 0;

  const methods = await h.count("payment-methods");

  assert.deepEqual(await click({ type: "zibal", mode: "live", credentialsInput: await seal() }), { status: 200, body: { status: "ok" } });
  assert.equal(asked.at(-1).merchant, MERCHANT);
  assert.equal(await h.count("payment-methods"), methods);
  assert.equal(await h.count("payment-attempts"), 0);

  const [request] = received;

  assert.equal(request.url, "/payment/connection-test");
  assert.equal(request.authorization, `Bearer ${h.serviceToken}`);
  // CMS never holds the plaintext, so it cannot send it.
  assert.equal(request.body.includes(MERCHANT), false);
});

test("the stored credentials are tested when the form has none, and only for their own type", async () => {
  useApi();
  zibalResult = 102;

  const method = await h.payload.create({ collection: "payment-methods", data: { type: "zibal", title: "Z", mode: "live", credentialsInput: { merchant: "stored-merchant-1" } } });
  const { status, body } = await click({ id: method.id, type: "zibal", mode: "live" });

  assert.equal(status, 200);
  assert.deepEqual([body.status, body.code], ["failed", "ZIBAL_RESULT_102"]);
  assert.equal(asked.at(-1).merchant, "stored-merchant-1");
  assert.deepEqual(await click({ id: String(method.id), type: "snapppay", mode: "live" }), { status: 400, body: { code: "CREDENTIALS_MISSING" } });
  assert.deepEqual(await click({ id: 999_999, type: "zibal", mode: "live" }), { status: 404, body: { code: "METHOD_NOT_FOUND" } });

  const empty = await h.payload.create({ collection: "payment-methods", data: { type: "zibal", title: "E", mode: "live" } });

  assert.deepEqual(await click({ id: empty.id, type: "zibal", mode: "live" }), { status: 400, body: { code: "CREDENTIALS_MISSING" } });
});

test("only a payment admin can test, and a wrong input is refused before API is asked", async () => {
  useApi();
  received.length = 0;

  const body = { type: "zibal", mode: "live", credentialsInput: await seal() };

  assert.equal((await click(body, h.owner)).status, 403);
  assert.equal((await click(body, null)).status, 403);
  assert.deepEqual(await click({ ...body, credentialsInput: "plain-secret" }), { status: 400, body: { code: "INVALID_CREDENTIALS" } });
  assert.deepEqual(await click({ ...body, credentialsInput: { merchant: MERCHANT } }), { status: 400, body: { code: "INVALID_INPUT" } });
  assert.deepEqual(await click({ ...body, mode: "x" }), { status: 400, body: { code: "INVALID_INPUT" } });
  assert.deepEqual(await click({ ...body, type: "mock" }), { status: 400, body: { code: "TEST_NOT_SUPPORTED" } });
  assert.deepEqual(await click({ ...body, credentialsInput: null }), { status: 400, body: { code: "CREDENTIALS_MISSING" } });
  assert.equal(received.length, 0);
});

test("API says what is wrong with the credentials before it asks the provider", async () => {
  useApi();
  asked.length = 0;

  const test = async (body) => (await click({ type: "zibal", mode: "live", ...body })).body;

  assert.deepEqual(await test({ credentialsInput: await seal("zibal") }), { status: "failed", code: "TEST_CREDENTIALS_IN_LIVE" });
  assert.deepEqual(await test({ credentialsInput: await sealer.seal({ other: 1 }) }), { status: "failed", code: "INVALID_CREDENTIALS" });
  assert.equal(asked.length, 0);
  zibalResult = 100;
  assert.deepEqual(await test({ mode: "sandbox", credentialsInput: await seal("zibal") }), { status: "ok" });
  // This API has no SnappPay adapter.
  assert.deepEqual(await test({ type: "snapppay", credentialsInput: await seal() }), { status: "unknown", code: "METHOD_UNAVAILABLE" });
});

test("a provider that does not answer is unknown, never failed", async () => {
  useApi();
  zibalResult = new TypeError("fetch failed merchant-secret-4411", { cause: Object.assign(new Error("x"), { code: "ECONNRESET" }) });
  assert.deepEqual((await click({ type: "zibal", mode: "live", credentialsInput: await seal() })).body, { status: "unknown", code: "ECONNRESET" });

  useApi(serverWith({ adapterTimeoutMs: 30, fetch: () => new Promise(() => {}) }));
  assert.deepEqual((await click({ type: "zibal", mode: "live", credentialsInput: await seal() })).body, { status: "unknown", code: "GATEWAY_TIMEOUT" });
});

test("an API that is old, wrongly set up or away is named", async () => {
  const code = async (answer) => {
    api = answer;

    const { status, body } = await click({ type: "zibal", mode: "live", credentialsInput: await seal() });

    assert.deepEqual([status, body.status], [200, "unknown"]);

    return body.code;
  };

  assert.equal(await code(async () => new Response("Not found", { status: 404 })), "API_ROUTE_MISSING");
  assert.equal(await code((request) => serverWith({ serviceToken: "y".repeat(40) }).handleConnectionTest(request)), "API_REFUSED_TOKEN");
  assert.equal(await code((request) => serverWith({ serviceToken: undefined }).handleConnectionTest(request)), "API_NOT_CONFIGURED");
  assert.equal(await code(async () => new Response("<html>", { status: 200 })), "API_UNUSABLE_ANSWER");
  assert.equal(await code(async () => Response.json({ status: "great" })), "API_UNUSABLE_ANSWER");
  // A redirect would carry the token to another address.
  assert.equal(await code(async () => new Response(null, { status: 307, headers: { Location: `${url}/other` } })), "API_UNUSABLE_ANSWER");
  assert.equal(received.at(-1).url, "/payment/connection-test");
});

test("the API route answers only a request with the token, and never throws", async () => {
  const send = (init = {}) => server.handleConnectionTest(new Request("http://api.test/x", { method: "POST", headers: { Authorization: `Bearer ${h.serviceToken}` }, ...init }));

  assert.equal((await send({ headers: {} })).status, 401);
  assert.equal((await send({ headers: { Authorization: `Bearer ${h.serviceToken}x` } })).status, 401);
  assert.equal((await send()).status, 400);
  assert.equal((await send({ body: "{" })).status, 400);
  assert.equal((await send({ body: JSON.stringify({ type: "zibal", mode: "live", sealedCredentials: "x".repeat(70_000) }) })).status, 400);
  assert.equal((await send({ method: "GET" })).status, 400);

  const response = await send({ body: JSON.stringify({ type: "zibal", mode: "live", sealedCredentials: "not-sealed" }) });

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { status: "failed", code: "SEAL_INVALID" });
});

test("no line of a log holds a credential, a sealed token or the service token", async () => {
  const lines = JSON.stringify([log.entries, h.logs]);
  const method = await h.payload.db.findOne({ collection: "payment-methods", where: { type: { equals: "zibal" } }, req: await createLocalReq({}, h.payload) });

  assert.ok(lines.includes("payment.connection.tested"));
  for (const secret of [MERCHANT, "stored-merchant-1", h.serviceToken, method.sealedCredentials]) assert.equal(lines.includes(secret), false);
});
