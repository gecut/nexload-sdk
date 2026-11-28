import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";

import { withLogContext } from "@nexload-sdk/logger";
import { createTestLogger } from "@nexload-sdk/logger/testing";

import {
  createRevalidator,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyRevalidateRequest,
} from "../dist/index.mjs";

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

test("throws TypeError for invalid retries or timeoutMs", () => {
  for (const retries of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => createRevalidator({ url: "http://127.0.0.1:3000", retries }),
      TypeError,
    );
  }

  for (const timeoutMs of [
    Number.NaN,
    0,
    -100,
    Number.POSITIVE_INFINITY,
  ]) {
    assert.throws(
      () => createRevalidator({ url: "http://127.0.0.1:3000", timeoutMs }),
      TypeError,
    );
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
