import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import { httpCheck } from "../dist/index.js";
import { countedController, manager, until } from "./support/helpers.mjs";

const LARGE_BODY = "x".repeat(200_000);

/** A server on 127.0.0.1 that ends with the test. `open` counts its living connections. */
async function serve(t, handler) {
  const sockets = new Set();
  const server = createServer(handler);
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  t.after(() => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }));

  return { url: `http://127.0.0.1:${server.address().port}`, open: () => sockets.size, server };
}

const answer = (status, body = "", headers = {}) => (_request, response) => {
  response.writeHead(status, headers).end(body);
};

async function probe(url, options, scope = "readiness") {
  const report = await manager(httpCheck("upstream", url, options)).run(scope);

  return { ...report.checks[0], report };
}

for (const status of [200, 503]) {
  test(`an unread body does not keep its connection, status ${status}`, async (t) => {
    const { url, open } = await serve(t, answer(status, LARGE_BODY));
    const health = manager(httpCheck("upstream", url));

    for (let run = 0; run < 20; run += 1) {
      const { checks: [result] } = await health.run("readiness");
      assert.equal(result.status, status === 200 ? "ok" : "unhealthy");
      assert.equal(result.metrics.statusCode, status);
      assert.equal(result.metrics.responseBytes, null);
    }

    // The client of Node.js opens one or two idle connections in advance, however many runs there are.
    await until(() => open() <= 4, "the connections of the unread bodies are closed");
  });
}

for (const status of [200, 503]) {
  test(`the verdict does not wait for another reader of the answer, status ${status}`, async (t) => {
    const { url } = await serve(t, answer(status, "ok"));
    const { fetch } = globalThis;
    const clones = [];
    // Tools that record or cache answers keep a clone. The other half of the body then never ends its cancel.
    t.mock.method(globalThis, "fetch", async (...args) => {
      const response = await fetch(...args);
      clones.push(response.clone());

      return response;
    });

    const result = await probe(url, { timeoutMs: 500 });
    assert.equal(result.timedOut, false);
    assert.equal(result.status, status === 200 ? "ok" : "unhealthy");
    assert.equal(result.error?.code, status === 200 ? undefined : "HTTP_STATUS_MISMATCH");
    assert.equal(result.metrics.statusCode, status);
    assert.deepEqual(await Promise.all(clones.map((clone) => clone.text())), ["ok"], "the clone stays readable");
  });
}

test("a body that cannot be cancelled does not change the verdict", async (t) => {
  const { url } = await serve(t, answer(200, "ok"));
  const { fetch } = globalThis;
  t.mock.method(globalThis, "fetch", async (...args) => {
    const response = await fetch(...args);
    // The cancel of a locked body rejects.
    response.body.getReader();

    return response;
  });
  const result = await probe(url);
  assert.equal(result.status, "ok");
  assert.equal(result.metrics.statusCode, 200);
});

test("the expected status can be a number, a list or a range", async (t) => {
  const { url } = await serve(t, (request, response) => {
    response.writeHead(Number(request.url.slice(1))).end();
  });
  const cases = [
    [undefined, 200, true],
    [undefined, 399, true],
    [undefined, 400, false],
    [404, 404, true],
    [404, 200, false],
    [[200, 404], 404, true],
    [[200, 404], 201, false],
    [{ min: 200, max: 204 }, 204, true],
    [{ min: 200, max: 204 }, 205, false],
  ];

  for (const [expectedStatus, status, ok] of cases) {
    const result = await probe(`${url}/${status}`, { expectedStatus });
    const name = `${JSON.stringify(expectedStatus)} and ${status}`;
    assert.equal(result.status, ok ? "ok" : "unhealthy", name);
    assert.equal(result.error?.code, ok ? undefined : "HTTP_STATUS_MISMATCH", name);
    assert.equal(result.metrics.statusCode, status, name);
    assert.equal(result.metrics.up, ok, name);
  }
});

test("a redirect that the caller expects is not followed", async (t) => {
  const { url } = await serve(t, (request, response) => {
    if (request.url === "/login") response.writeHead(200).end("login");
    else response.writeHead(302, { location: "/login" }).end();
  });
  const cases = [
    [{}, "ok", 200],
    [{ expectedStatus: 302 }, "ok", 302],
    [{ expectedStatus: [301, 302] }, "ok", 302],
    [{ expectedStatus: { min: 200, max: 399 } }, "ok", 302],
    [{ expectedStatus: 301 }, "unhealthy", 302],
    // 304 is no redirect, so this caller expects the page behind it.
    [{ expectedStatus: [200, 304] }, "ok", 200],
    [{ expectedStatus: 302, redirect: "follow" }, "unhealthy", 200],
    [{ redirect: "manual" }, "ok", 302],
    [{ expectedStatus: 200, redirect: "manual" }, "unhealthy", 302],
  ];

  for (const [options, status, statusCode] of cases) {
    const result = await probe(url, options);
    assert.deepEqual([result.status, result.metrics.statusCode], [status, statusCode], JSON.stringify(options));
  }

  const refused = await probe(url, { redirect: "error" });
  assert.equal(refused.status, "unhealthy");
  assert.equal(refused.error.code, "HEALTHCHECK_DEPENDENCY_UNAVAILABLE");
});

test("validateBody decides about an answer", async (t) => {
  const { url } = await serve(t, answer(200, "سلام login"));
  const seen = [];
  const accepted = await probe(url, {
    validateBody: async (body, response) => {
      seen.push([body, response.status]);

      return true;
    },
  });
  assert.equal(accepted.status, "ok");
  assert.deepEqual(seen, [["سلام login", 200]]);
  assert.equal(accepted.metrics.responseBytes, 14, "bytes, not characters");

  const refused = await probe(url, { validateBody: () => false });
  assert.equal(refused.status, "unhealthy");
  assert.equal(refused.error.code, "HTTP_BODY_MISMATCH");
  assert.equal(refused.error.causeName, undefined);
  assert.equal(refused.metrics.responseBytes, 14);
  assert.equal(refused.metrics.up, false);
});

test("a validateBody that throws is a mismatch of the body, not an unavailable dependency", async (t) => {
  const { url } = await serve(t, answer(200, "not json"));

  for (const validateBody of [
    () => { throw new TypeError("no field status"); },
    () => Promise.reject(new TypeError("no field status")),
  ]) {
    const result = await probe(url, { validateBody });
    assert.equal(result.status, "unhealthy");
    assert.equal(result.metrics.statusCode, 200);
    assert.equal(result.metrics.responseBytes, 8);
    assert.deepEqual(result.error, {
      code: "HTTP_BODY_MISMATCH",
      message: "HTTP body did not match.",
      causeName: "TypeError",
      causeMessage: "no field status",
    });
  }
});

test("a body that breaks off is an unavailable dependency", async (t) => {
  const { url } = await serve(t, (_request, response) => {
    response.writeHead(200, { "content-length": "100" });
    response.write("half");
    setImmediate(() => response.destroy());
  });
  const result = await probe(url, { validateBody: () => true });
  assert.equal(result.status, "unhealthy");
  assert.equal(result.error.code, "HEALTHCHECK_DEPENDENCY_UNAVAILABLE");
});

test("a closed port is an unavailable dependency", async (t) => {
  const { url, server } = await serve(t, answer(200));
  await new Promise((resolve) => { server.close(resolve); });
  const result = await probe(url);
  assert.equal(result.status, "unhealthy");
  assert.equal(result.error.code, "HEALTHCHECK_DEPENDENCY_UNAVAILABLE");
  assert.equal(result.error.causeName, "TypeError");
  assert.equal(result.metrics.statusCode, null);
});

test("a slow server times out and its request is dropped", async (t) => {
  let dropped = false;
  const { url } = await serve(t, (_request, response) => {
    response.on("close", () => { dropped = true; });
  });
  const result = await probe(url, { timeoutMs: 50 });
  assert.equal(result.status, "unhealthy");
  assert.equal(result.timedOut, true);
  assert.equal(result.error.code, "CHECK_TIMEOUT");
  await until(() => dropped, "the pending request is closed");
});

test("method, headers and body are sent", async (t) => {
  const requests = [];
  const { url } = await serve(t, async (request, response) => {
    const chunks = await request.setEncoding("utf8").toArray();
    requests.push([request.method, request.headers["x-probe"], chunks.join("")]);
    response.writeHead(200).end("answer");
  });

  const post = await probe(url, { method: "POST", headers: { "x-probe": "1" }, body: "ping" });
  const head = await probe(url, { method: "HEAD" });
  assert.deepEqual([post.status, head.status], ["ok", "ok"]);
  assert.deepEqual(requests, [["POST", "1", "ping"], ["HEAD", undefined, ""]]);
});

test("the critical option makes a dependency optional or required", async (t) => {
  const { url } = await serve(t, answer(503));
  const cases = [
    [undefined, "readiness", "unhealthy"],
    [undefined, "diagnostics", "degraded"],
    [false, "readiness", "degraded"],
    [true, "diagnostics", "unhealthy"],
    [{ readiness: false }, "readiness", "degraded"],
    [{ diagnostics: true }, "diagnostics", "unhealthy"],
  ];

  for (const [critical, scope, status] of cases) {
    const { report } = await probe(url, { critical, scopes: ["readiness", "diagnostics"] }, scope);
    assert.equal(report.status, status, `${JSON.stringify(critical)} in ${scope}`);
  }
});

test("a finished run leaves no listener on the signal of the caller", async (t) => {
  const { url } = await serve(t, answer(200, LARGE_BODY));
  const { signal, left } = countedController();
  await manager(httpCheck("upstream", url)).run("readiness", { signal });
  assert.equal(left(), 0);
});
