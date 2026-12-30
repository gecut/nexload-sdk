// Run by `server-process.test.mjs` with Node and with Bun. Nothing here ends the process: it must exit by itself once
// the HTTP server is closed and the worker is stopped, although one provider call never settles.
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { Readable } from "node:stream";

import { createTestLogger } from "@nexload-sdk/logger/testing";
import { createSealer } from "@nexload-sdk/seal";

import { defineAdapter, mockDescriptor, PAYMENT_SEAL_PURPOSE } from "../../dist/index.js";
import { createPaymentServer } from "../../dist/server/index.js";

const keys = generateKeyPairSync("x25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const sealedCredentials = await createSealer({ publicKey: keys.publicKey, purpose: PAYMENT_SEAL_PURPOSE }).seal({ merchant: "merchant-1" });
const payable = { amount: 1_000_000, unit: "IRR" };
const method = { methodType: "mock", mode: "sandbox", payable, sealedCredentials };

/** The attempts in CMS: the one that the script starts, and one that only the worker asks about. */
const attempts = new Map([
  ["paid", { status: "created" }],
  ["hung", { status: "redirected", authority: "authority-hung" }],
]);
const cms = {
  startAttempt: async () => ({ attemptId: "paid", status: attempts.get("paid").status, ...method }),
  attachAuthority: async ({ attemptId, authority }) => {
    attempts.set(attemptId, { status: "redirected", authority });

    return { status: "redirected" };
  },
  beginVerify: async ({ attemptId }) => {
    const { status, authority } = attempts.get(attemptId);

    return status === "paid" ? { state: "final", status, invoiceId: "1" } : { state: "verify", ...method, authority };
  },
  recordVerification: async ({ attemptId, result }) => {
    if (result.status === "paid") attempts.get(attemptId).status = "paid";

    return { attemptStatus: attempts.get(attemptId).status, invoiceStatus: "paid", invoiceId: "1" };
  },
  listStuckAttempts: async () => ({
    attempts: [...attempts]
      .filter(([, { status }]) => status === "redirected")
      .map(([attemptId, { status, authority }]) => ({ attemptId, status, authority, ...method, pastVerifyDeadline: false, createdAt: new Date().toISOString() })),
  }),
  claimTasks: async () => ({ tasks: [] }),
};

/** Provider calls about the attempt `paid`. */
let paymentCalls = 0;
const asked = Promise.withResolvers();
const adapter = defineAdapter(mockDescriptor, {
  request: async ({ attempt }) => ({ authority: `authority-${attempt.id}`, redirect: { method: "GET", url: "https://provider.invalid/pay" } }),
  verify: async ({ amount }) => {
    paymentCalls += 1;

    return { status: "paid", verifiedAmount: amount };
  },
  inquiry: async ({ attempt }) => {
    if (attempt.id === "paid") paymentCalls += 1;
    asked.resolve();
    await new Promise(() => {});
  },
  parseCallback: async (request) => ({ authority: new URLSearchParams(await request.text()).get("authority") ?? undefined, outcomeHint: "unknown" }),
  redact: (raw) => raw,
});

const server = createPaymentServer({
  cms: { payment: cms },
  sealPrivateKeys: [keys.privateKey],
  callbackUrl: "https://api.example.test/payment/callback",
  resultUrl: "https://shop.example.test/payment/result",
  adapters: [adapter],
  logger: createTestLogger().logger,
});

const handle = (request) => server.handleCallback(new URL(request.url).pathname.split("/").at(-1), request);

/** Serves `handle` with the HTTP server of the runtime. */
async function listen() {
  if (globalThis.Bun) {
    const http = globalThis.Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: handle });

    return { url: http.url.origin, close: () => http.stop() };
  }

  const http = createServer(async (req, res) => {
    const request = new Request(`http://127.0.0.1${req.url}`, { method: req.method, headers: req.headers, body: Readable.toWeb(req), duplex: "half" });
    const response = await handle(request);

    res.writeHead(response.status, Object.fromEntries(response.headers)).end();
  });

  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));

  return { url: `http://127.0.0.1:${http.address().port}`, close: () => new Promise((resolve) => http.close(resolve)) };
}

const http = await listen();

/**
 * Posts a callback for the attempt `paid` as the browser does and returns the status of the result page. Each one gets
 * its own connection, because a server closes the one of a body that nobody read.
 */
async function post(body) {
  const response = await fetch(`${http.url}/payment/callback/paid`, { method: "POST", headers: { connection: "close" }, body, duplex: "half", redirect: "manual" });

  return new URL(response.headers.get("Location")).searchParams.get("status");
}

const started = await server.start({ invoiceId: "1", methodId: "1", ownerId: "1", idempotencyKey: "k-1", expectedPayable: payable });
const form = () => new URLSearchParams({ authority: "authority-paid" });
const large = [];

// Each round once with a length and once in chunks, so that the body is refused before it is read and while it arrives.
for (let round = 0; round < 5; round += 1) {
  large.push(await post("x".repeat(100_000 + round * 10_000)));
  large.push(await post(Readable.toWeb(Readable.from(Array.from({ length: 6 }, () => Buffer.alloc(20_000 + round * 2_000))))));
}

const callback = await post(form());
const callsForOnePayment = paymentCalls;
const worker = server.worker({ intervalMs: 5 });

worker.start();
await asked.promise;
await post(form());

const running = worker.status();

await worker.stop({ timeoutMs: 100 });
await http.close();
process.stdout.write(
  JSON.stringify({
    start: started.kind,
    callback,
    large: [...new Set(large)],
    running: { state: running.state, hasPass: running.runningSince !== null },
    state: worker.status().state,
    secondPaymentCalls: paymentCalls - callsForOnePayment,
  }),
);
