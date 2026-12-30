import assert from "node:assert/strict";
import { createServer } from "node:http";
import process from "node:process";
import { test } from "node:test";

import { withLogContext } from "@nexload-sdk/logger";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import {
  createRevalidator,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyRevalidateRequest,
} from "../dist/index.js";
import * as sender from "../dist/sender.js";

async function startTestServer(handler) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const entry = {
      method: req.method,
      url: req.url,
      headers: req.headers,
      rawBody,
    };
    requests.push(entry);
    await handler(entry, res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${address.port}`;

  return {
    url,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test("sends signed JSON", async () => {
  const server = await startTestServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });

  try {
    const { logger, entries } = createTestLogger({ level: "debug" });
    const revalidator = createRevalidator({
      url: server.url,
      secret: "k",
      logger,
    });

    await revalidator.send({
      tags: ["products", "products"],
      paths: ["/shop/میز"],
    });

    assert.equal(server.requests.length, 1);
    const req = server.requests[0];
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/api/revalidate");
    assert.equal(req.headers["content-type"], "application/json");
    assert.deepEqual(JSON.parse(req.rawBody), {
      tags: ["products"],
      paths: [{ path: "/shop/%D9%85%DB%8C%D8%B2" }],
    });
    assert.equal(
      verifyRevalidateRequest({
        body: req.rawBody,
        timestamp: req.headers[TIMESTAMP_HEADER] ?? null,
        signature: req.headers[SIGNATURE_HEADER] ?? null,
        secret: "k",
      }),
      true,
    );
    assert.ok(
      entries.some(
        (e) =>
          e.event === "revalidate.request.sent" &&
          e.msg === "revalidate.request.sent",
      ),
    );
  } finally {
    await server.close();
  }
});

test("unsigned when no secret", async () => {
  const server = await startTestServer((_req, res) => {
    res.writeHead(200);
    res.end("{}");
  });

  try {
    const { logger } = createTestLogger();
    const revalidator = createRevalidator({ url: server.url, logger });

    await revalidator.send({ tags: ["products"] });

    assert.equal(server.requests.length, 1);
    const req = server.requests[0];
    assert.equal(req.headers[SIGNATURE_HEADER], undefined);
    assert.match(String(req.headers[TIMESTAMP_HEADER]), /^\d+$/);
  } finally {
    await server.close();
  }
});

test("retries 503 then succeeds", async () => {
  let count = 0;
  const server = await startTestServer((_req, res) => {
    count += 1;
    res.writeHead(count < 3 ? 503 : 200);
    res.end("{}");
  });

  try {
    const { logger, entries } = createTestLogger();
    const revalidator = createRevalidator({
      url: server.url,
      retries: 2,
      logger,
    });

    await revalidator.send({ tags: ["products"] });

    assert.equal(server.requests.length, 3);
    const retried = entries.filter(
      (e) => e.event === "revalidate.request.retried",
    );
    assert.equal(retried.length, 2);
    assert.ok(
      entries.some(
        (e) =>
          e.event === "revalidate.request.sent" &&
          e.msg === "revalidate.request.sent",
      ),
    );
  } finally {
    await server.close();
  }
});

test("does not retry 401", async () => {
  const server = await startTestServer((_req, res) => {
    res.writeHead(401);
    res.end("{}");
  });

  try {
    const { logger, entries } = createTestLogger();
    const revalidator = createRevalidator({
      url: server.url,
      retries: 2,
      logger,
    });

    await assert.rejects(
      () => revalidator.send({ tags: ["products"] }),
      (err) => err instanceof Error && err.status === 401,
    );

    assert.equal(server.requests.length, 1);
    assert.ok(entries.some((e) => e.event === "revalidate.request.failed"));
  } finally {
    await server.close();
  }
});

for (const status of [408, 429, 500]) {
  test(`retries ${status} and rejects with it in the end`, async () => {
    const server = await startTestServer((_req, res) => {
      res.writeHead(status);
      res.end("{}");
    });

    try {
      const { logger, entries } = createTestLogger();
      const revalidator = createRevalidator({
        url: server.url,
        retries: 1,
        logger,
      });

      await assert.rejects(
        () => revalidator.send({ tags: ["products"] }),
        (err) => err instanceof Error && err.status === status,
      );

      assert.equal(server.requests.length, 2);
      assert.deepEqual(
        entries.map((e) => [e.event, e.level, e.status, e.attempt]),
        [
          ["revalidate.request.retried", "warn", status, 1],
          ["revalidate.request.failed", "error", status, 2],
        ],
      );
    } finally {
      await server.close();
    }
  });
}

test("a refused connection is retried `retries` times", async () => {
  const server = await startTestServer(() => {});
  // The port is free again.
  await server.close();

  const { logger, entries } = createTestLogger();
  const revalidator = createRevalidator({
    url: server.url,
    retries: 2,
    logger,
  });

  await assert.rejects(() => revalidator.send({ tags: ["products"] }));
  assert.deepEqual(
    entries.map(({ event }) => event),
    [
      "revalidate.request.retried",
      "revalidate.request.retried",
      "revalidate.request.failed",
    ],
  );
});

test("the deadline leaves no timer and no listener", async (t) => {
  // An own deadline: `AbortSignal.timeout()` cannot be cleared.
  const TIMEOUT_MS = 4321;
  const setTimer = t.mock.method(globalThis, "setTimeout").mock;
  const clearTimer = t.mock.method(globalThis, "clearTimeout").mock;
  const signals = [];
  const { fetch } = globalThis;
  t.mock.method(globalThis, "fetch", (url, init) => {
    signals.push(init.signal);

    return fetch(url, init);
  });
  const countTimers = () =>
    process.getActiveResourcesInfo().filter((name) => name === "Timeout")
      .length;

  const open = [];
  const answers = {
    success: (res) => res.writeHead(200).end("{}"),
    failure: (res) => res.writeHead(401).end("{}"),
    timeout: (res) => open.push(res),
  };

  for (const [name, answer] of Object.entries(answers)) {
    const server = await startTestServer((_req, res) => answer(res));
    const timeoutMs = name === "timeout" ? 50 : TIMEOUT_MS;
    const { logger } = createTestLogger();
    const revalidator = createRevalidator({
      url: server.url,
      timeoutMs,
      retries: 0,
      logger,
    });
    const before = countTimers();

    await revalidator.send({ tags: ["products"] }).catch(() => {});

    assert.equal(countTimers(), before, name);
    const deadlines = setTimer.calls.filter(
      ({ arguments: [, ms] }) => ms === timeoutMs,
    );
    assert.equal(deadlines.length, 1, name);
    assert.ok(
      clearTimer.calls.some(
        ({ arguments: [timer] }) => timer === deadlines[0].result,
      ),
      name,
    );
    assert.equal(signals.at(-1).aborted, name === "timeout", name);

    setTimer.resetCalls();
    for (const res of open.splice(0)) {
      res.destroy();
    }
    await server.close();
  }
});

test("an answer counts when its body cannot be cancelled", async (t) => {
  const { logger } = createTestLogger();
  const revalidator = createRevalidator({
    url: "http://test.invalid",
    retries: 0,
    logger,
  });
  const cancel = () => Promise.reject(new Error("cancel failed"));

  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    status: 200,
    body: { cancel },
  }));
  await revalidator.send({ tags: ["products"] });
});

test("the pause between two attempts grows to 5 s at most", () => {
  assert.ok(sender.backoffMs(1) >= 200 && sender.backoffMs(1) <= 300);
  assert.ok(sender.backoffMs(2) >= 400 && sender.backoffMs(2) <= 500);
  for (const attempt of [6, 20, 5000]) {
    assert.ok(sender.backoffMs(attempt) >= 5000 && sender.backoffMs(attempt) <= 5100);
  }
});

test("times out", async () => {
  const openSockets = [];
  const server = createServer((_req, res) => {
    openSockets.push(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${address.port}`;

  try {
    const { logger } = createTestLogger();
    const revalidator = createRevalidator({
      url,
      timeoutMs: 100,
      retries: 0,
      logger,
    });

    const start = Date.now();
    await assert.rejects(() => revalidator.send({ tags: ["products"] }));
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 1000, `Expected timeout < 1000ms, got ${elapsed}ms`);
  } finally {
    for (const res of openSockets) {
      res.destroy();
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test("chunks 120 tags into 3 requests", async () => {
  const server = await startTestServer((_req, res) => {
    res.writeHead(200);
    res.end("{}");
  });

  try {
    const { logger } = createTestLogger();
    const revalidator = createRevalidator({ url: server.url, logger });
    const tags = Array.from({ length: 120 }, (_, i) => `tag:${i}`);

    await revalidator.send({ tags });

    assert.equal(server.requests.length, 3);
    assert.deepEqual(
      server.requests.map((r) => JSON.parse(r.rawBody).tags.length),
      [50, 50, 20],
    );
  } finally {
    await server.close();
  }
});

test("throws on missing url unless enabled is false", async () => {
  assert.throws(
    () => createRevalidator({ url: undefined }),
    TypeError,
  );

  const { logger, entries } = createTestLogger({ level: "debug" });
  const disabled = createRevalidator({
    url: undefined,
    enabled: false,
    logger,
  });

  await disabled.send({ tags: ["products"] });
  await disabled.flush();
  assert.ok(
    entries.some(
      (e) => e.level === "debug" && e.event === "revalidate.client.disabled",
    ),
  );
});

test("a url that fetch refuses and quotes throws at creation, without its password", () => {
  for (const url of [
    "https://user:PASSWORD@staging.example.com",
    "https://PASSWORD@staging.example.com",
    "https://user:PASS/WORD@staging.example.com",
    "user:PASSWORD@staging.example.com",
    "staging.example.com",
    "/web",
  ]) {
    assert.throws(
      () => createRevalidator({ url }),
      (error) => {
        assert.ok(error instanceof TypeError);
        assert.equal(
          error.message,
          "payload-revalidate: url must be an http or https URL without a username and password",
        );
        assert.equal(error.cause, undefined);

        return true;
      },
      url,
    );
  }

  assert.doesNotThrow(() => createRevalidator({ url: "https://example.com/web/" }));
  // Nothing is sent, so nothing can be quoted.
  assert.doesNotThrow(() => createRevalidator({ enabled: false, url: "/web" }));
});

test("send rejects invalid target with zero requests", async () => {
  const server = await startTestServer((_req, res) => {
    res.writeHead(200);
    res.end("{}");
  });

  try {
    const { logger } = createTestLogger();
    const revalidator = createRevalidator({ url: server.url, logger });

    await assert.rejects(
      () => revalidator.send({ tags: ["a b"] }),
      TypeError,
    );
    assert.equal(server.requests.length, 0);
  } finally {
    await server.close();
  }
});

test("x-trace-id forwarded from log context", async () => {
  const server = await startTestServer((_req, res) => {
    res.writeHead(200);
    res.end("{}");
  });

  try {
    const { logger } = createTestLogger();
    const revalidator = createRevalidator({ url: server.url, logger });

    await withLogContext({ traceId: "trace-12345678" }, () =>
      revalidator.send({ tags: ["products"] }),
    );

    assert.equal(server.requests.length, 1);
    assert.equal(server.requests[0].headers["x-trace-id"], "trace-12345678");
  } finally {
    await server.close();
  }
});

test("a trace ID that no header can carry is left out", async () => {
  const server = await startTestServer((_req, res) => {
    res.writeHead(200);
    res.end("{}");
  });

  try {
    const { logger, entries } = createTestLogger();
    const revalidator = createRevalidator({
      url: server.url,
      retries: 0,
      logger,
    });

    for (const traceId of ["سفارش-12345", "trace\r\nx-other: 1", "trace\u0000"]) {
      await withLogContext({ traceId }, () =>
        revalidator.send({ tags: ["products"] }),
      );
    }

    assert.equal(server.requests.length, 3);
    for (const { headers } of server.requests) {
      assert.equal("x-trace-id" in headers, false);
      assert.equal("x-other" in headers, false);
    }
    // The log entries still have it.
    assert.equal(entries[0].traceId, "سفارش-12345");
  } finally {
    await server.close();
  }
});

test("flush waits for unawaited in-flight send calls", async () => {
  const server = await startTestServer(async (_req, res) => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    res.writeHead(200);
    res.end("{}");
  });

  try {
    const { logger } = createTestLogger();
    const revalidator = createRevalidator({ url: server.url, logger });

    void revalidator.send({ tags: ["products"] });
    await revalidator.flush();

    assert.equal(server.requests.length, 1);
  } finally {
    await server.close();
  }
});

test("throws TypeError for invalid retries, retryForMs or timeoutMs", async () => {
  for (const retries of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => createRevalidator({ url: "http://127.0.0.1:3000", retries }),
      TypeError,
    );
  }

  for (const retryForMs of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => createRevalidator({ url: "http://127.0.0.1:3000", retryForMs }),
      TypeError,
    );
  }

  const revalidator = createRevalidator({ url: "http://127.0.0.1:3000" });

  // A longer time than 2 ** 31 - 1 ms would end a timer at once.
  for (const timeoutMs of [
    Number.NaN,
    0,
    -100,
    2 ** 31,
    Number.POSITIVE_INFINITY,
  ]) {
    assert.throws(
      () => createRevalidator({ url: "http://127.0.0.1:3000", timeoutMs }),
      TypeError,
    );
    await assert.rejects(revalidator.flush({ timeoutMs }), TypeError);
  }
});

test("does not follow redirects and treats 302 as non-retryable failure", async () => {
  const server = await startTestServer((_req, res) => {
    res.writeHead(302, { location: "/other" });
    res.end();
  });

  try {
    const { logger, entries } = createTestLogger();
    const revalidator = createRevalidator({
      url: server.url,
      retries: 2,
      logger,
    });

    await assert.rejects(
      () => revalidator.send({ tags: ["products"] }),
      (err) => err instanceof Error && err.status === 302,
    );

    assert.equal(server.requests.length, 1);
    assert.ok(entries.some((e) => e.event === "revalidate.request.failed"));
  } finally {
    await server.close();
  }
});

test("K1: send attempts all chunks when first chunk fails and rejects with first error status", async () => {
  let count = 0;
  const server = await startTestServer((_req, res) => {
    count += 1;
    res.writeHead(count === 1 ? 401 : 200);
    res.end("{}");
  });

  try {
    const { logger } = createTestLogger();
    const revalidator = createRevalidator({
      url: server.url,
      retries: 2,
      logger,
    });
    const tags = Array.from({ length: 120 }, (_, i) => `tag:${i}`);

    await assert.rejects(
      () => revalidator.send({ tags }),
      (err) => err instanceof Error && err.status === 401,
    );

    assert.equal(server.requests.length, 3);
    assert.deepEqual(
      server.requests.map((r) => JSON.parse(r.rawBody).tags.length),
      [50, 50, 20],
    );
  } finally {
    await server.close();
  }
});
