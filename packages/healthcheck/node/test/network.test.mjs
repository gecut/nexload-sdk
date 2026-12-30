import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import dns from "node:dns";
import { Resolver } from "node:dns/promises";
import { getEventListeners } from "node:events";
import net from "node:net";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createHealthManager } from "@nexload-sdk/healthcheck";

import { dnsCheck, tcpCheck } from "../dist/index.js";
import { startDnsServer } from "./support/dns-server.mjs";

const app = fileURLToPath(new URL("./support/dns-app.mjs", import.meta.url));

async function probe(check, scope = "readiness") {
  const report = await createHealthManager({ service: { name: "test" }, checks: [check] }).run(scope);

  return { ...report.checks[0], report };
}

/** Calls the check itself, with a signal of the test. */
const direct = (check, signal) => check.run({ signal, now: () => performance.now() });

async function until(condition, message) {
  const end = Date.now() + 1_500;

  while (!condition()) {
    if (Date.now() > end) throw new Error(`Not reached: ${message}`);
    await new Promise((resolve) => { setTimeout(resolve, 1); });
  }
}

/** A TCP server on 127.0.0.1 that ends with the test. */
async function listen(t) {
  const sockets = new Set();
  let total = 0;
  const server = net.createServer((socket) => {
    total += 1;
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
    socket.resume();
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const close = () => new Promise((resolve) => {
    server.close(resolve);
    for (const socket of sockets) socket.destroy();
  });
  t.after(close);

  return { host: "127.0.0.1", port: server.address().port, open: () => sockets.size, total: () => total, close };
}

/** Points the DNS of this process to a server of the test. */
async function useDnsServer(t, reply) {
  const before = dns.getServers();
  const server = await startDnsServer({ reply });
  dns.setServers([server.address]);
  t.after(() => {
    dns.setServers(before);

    return server.close();
  });

  return server;
}

test("tcpCheck finds an open port and closes its socket", async (t) => {
  const { host, port, open, total } = await listen(t);
  const result = await probe(tcpCheck("db", { host, port }));
  assert.equal(result.status, "ok");
  assert.equal(result.component, "tcp");
  assert.equal(result.metrics.up, true);
  assert.ok(result.metrics.latencyMs >= 0);
  await until(() => total() === 1 && open() === 0, "the socket is closed");
});

test("tcpCheck reports a closed port", async (t) => {
  const { host, port, close } = await listen(t);
  await close();
  const result = await probe(tcpCheck("db", { host, port }));
  assert.equal(result.status, "unhealthy");
  assert.equal(result.metrics.up, false);
  assert.equal(result.error.code, "TCP_CONNECT_FAILED");
  assert.match(result.error.causeMessage, /ECONNREFUSED/);
});

test("tcpCheck ends when its signal aborts", async (t) => {
  const { host, port, open } = await listen(t);
  const controller = new AbortController();
  const pending = direct(tcpCheck("db", { host, port }), controller.signal);
  controller.abort();
  const result = await pending;
  assert.equal(result.status, "unhealthy");
  assert.equal(result.error.causeMessage, "TCP check aborted.");
  await until(() => open() === 0, "the socket is closed");
});

test("tcpCheck opens no socket for an aborted signal", async (t) => {
  const { host, port, total } = await listen(t);
  const check = tcpCheck("db", { host, port });
  const result = await direct(check, AbortSignal.abort());
  assert.equal(result.status, "unhealthy");
  assert.equal(result.error.code, "TCP_CONNECT_FAILED");
  // The second probe shows that the server had the time to see a first one.
  await probe(check);
  await until(() => total() > 0, "the second probe arrives");
  assert.equal(total(), 1);
});

test("tcpCheck leaves no listener on its signal", async (t) => {
  const { host, port, close } = await listen(t);
  const { signal } = new AbortController();
  const check = tcpCheck("db", { host, port });
  assert.equal((await direct(check, signal)).status, "ok");
  assert.equal(getEventListeners(signal, "abort").length, 0);
  await close();
  assert.equal((await direct(check, signal)).status, "unhealthy");
  assert.equal(getEventListeners(signal, "abort").length, 0);
});

test("dnsCheck counts the records of the servers that the app has set", async (t) => {
  const { queries } = await useDnsServer(t, "a");
  const result = await probe(dnsCheck("dns", { hostname: "db.test" }));
  assert.equal(result.status, "ok");
  assert.equal(result.component, "dns");
  assert.equal(result.metrics.records, 1);
  assert.ok(result.metrics.latencyMs >= 0);
  assert.equal(queries(), 1);
});

test("dnsCheck copies the servers only when the app has changed them", async (t) => {
  // A copy loses the zone of a link-local server such as fe80::1%eth0.
  const copies = t.mock.method(Resolver.prototype, "setServers");
  t.mock.method(Resolver.prototype, "resolve", async () => ["127.0.0.1"]);
  const check = dnsCheck("dns", { hostname: "db.test" });

  assert.equal((await probe(check)).status, "ok");
  assert.equal(copies.mock.callCount(), 0);

  const { address } = await useDnsServer(t, "a");
  assert.equal((await probe(check)).status, "ok");
  assert.deepEqual(copies.mock.calls.map((call) => call.arguments), [[[address]]]);
});

test("dnsCheck reports an unknown name", async (t) => {
  await useDnsServer(t, "nxdomain");
  const result = await probe(dnsCheck("dns", { hostname: "missing.test", recordType: "AAAA" }));
  assert.equal(result.status, "unhealthy");
  assert.equal(result.metrics.records, 0);
  assert.equal(result.error.code, "DNS_RESOLVE_FAILED");
  assert.equal(result.error.causeName, "Error");
  assert.match(result.error.causeMessage, /ENOTFOUND missing\.test/);
});

test("dnsCheck ends when its signal aborts and leaves no listener", async (t) => {
  const { queries } = await useDnsServer(t, "silent");
  const check = dnsCheck("dns", { hostname: "db.test" });
  const controller = new AbortController();
  const pending = direct(check, controller.signal);
  assert.equal(getEventListeners(controller.signal, "abort").length, 1);
  await until(() => queries() === 1, "the query arrives");
  controller.abort();
  const result = await pending;
  assert.equal(result.status, "unhealthy");
  assert.match(result.error.causeMessage, /ECANCELLED/);
  assert.equal(getEventListeners(controller.signal, "abort").length, 0);

  assert.equal((await direct(check, AbortSignal.abort())).status, "unhealthy");
  assert.equal(queries(), 1, "no query for a signal that is aborted before the start");
});

test("dnsCheck asks again after a lost packet when it has the time", async (t) => {
  const { queries } = await useDnsServer(t, "a-on-retry");
  const result = await probe(dnsCheck("dns", { hostname: "db.test", timeoutMs: 20_000 }));
  assert.equal(result.status, "ok");
  assert.equal(queries(), 2);
});

test("a silent DNS server does not hold the process", async (t) => {
  const server = await startDnsServer({ reply: "silent" });
  t.after(server.close);
  const child = spawn(process.execPath, [app, server.address], { stdio: ["ignore", "pipe", "inherit"] });
  const timer = setTimeout(() => child.kill("SIGKILL"), 15_000);
  const output = (await child.stdout.setEncoding("utf8").toArray()).join("");
  clearTimeout(timer);
  assert.notEqual(output, "", "the process was still alive after 15 seconds");

  const { codes, heldMs } = JSON.parse(output);
  assert.deepEqual(codes, Array.from({ length: 10 }, () => "CHECK_TIMEOUT"));
  assert.ok(heldMs < 1_000, `the process was held for ${heldMs} ms`);
  assert.equal(server.queries(), 10);
});

test("the critical option makes a network dependency optional", async (t) => {
  await useDnsServer(t, "nxdomain");
  const { host, port, close } = await listen(t);
  await close();

  for (const create of [
    (options) => tcpCheck("db", { host, port, ...options }),
    (options) => dnsCheck("dns", { hostname: "missing.test", ...options }),
  ]) {
    const scopes = ["readiness", "diagnostics"];
    assert.equal((await probe(create({ scopes }))).report.status, "unhealthy");
    assert.equal((await probe(create({ scopes }), "diagnostics")).report.status, "degraded");
    assert.equal((await probe(create({ scopes, critical: false }))).report.status, "degraded");
    assert.equal((await probe(create({ scopes, critical: { diagnostics: true } }), "diagnostics")).report.status, "unhealthy");
  }
});
