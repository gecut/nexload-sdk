import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";

import { createRevalidator } from "../dist/index.js";
import { createHandler } from "../dist/next/handler.js";
import { makeReq } from "./fake-request.mjs";

async function startReceiverServer(handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];

    for await (const chunk of req) {
      chunks.push(chunk);
    }

    const body = Buffer.concat(chunks);
    const headers = new Headers();

    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) {
        for (const item of value) {
          headers.append(key, item);
        }
      } else if (value !== undefined) {
        headers.set(key, value);
      }
    }

    const request = new Request(`http://127.0.0.1${req.url ?? "/"}`, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });

    const response = await handler(request);
    const responseBody = Buffer.from(await response.arrayBuffer());

    res.writeHead(
      response.status,
      Object.fromEntries(response.headers.entries()),
    );
    res.end(responseBody);
  });

  await new Promise((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address();

  return {
    url: `http://127.0.0.1:${port}`,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

test("sender to receiver contract: Persian tag, encoded path, and dynamic [slug] path", async () => {
  const tagCalls = [];
  const pathCalls = [];
  const handler = createHandler(
    { secret: ["old", "k"] },
    {
      revalidateTag(tag) {
        tagCalls.push(tag);
      },
      revalidatePath(path, type) {
        pathCalls.push({ path, type });
      },
    },
  );

  const server = await startReceiverServer(handler);

  try {
    const revalidator = createRevalidator({ url: server.url, secret: "k" });

    await revalidator.send({
      tags: ["product:fa:میز"],
      paths: ["/shop/میز", { path: "/shop/[slug]", type: "page" }],
    });

    assert.deepEqual(tagCalls, ["product:fa:میز"]);
    assert.deepEqual(pathCalls, [
      { path: "/shop/%D9%85%DB%8C%D8%B2", type: undefined },
      { path: "/shop/[slug]", type: "page" },
    ]);
  } finally {
    await server.close();
  }
});

test("sender to receiver contract: 120 tags chunk into 3 handled requests with 120 tag calls", async () => {
  const tagCalls = [];
  let requestCount = 0;
  const handler = createHandler(
    { secret: ["old", "k"] },
    {
      revalidateTag(tag) {
        tagCalls.push(tag);
      },
      revalidatePath() {},
    },
  );

  const server = await startReceiverServer(async (request) => {
    requestCount += 1;

    return handler(request);
  });

  try {
    const revalidator = createRevalidator({ url: server.url, secret: "k" });
    const tags = Array.from({ length: 120 }, (_, i) => `tag:${i}`);

    await revalidator.send({ tags });

    assert.equal(requestCount, 3);
    assert.equal(tagCalls.length, 120);
    assert.deepEqual(tagCalls, tags);
  } finally {
    await server.close();
  }
});

test("sender to receiver contract: a removed document expires, a shared tag does not", async () => {
  const modes = [];
  const handler = createHandler(
    { secret: "k" },
    {
      revalidateTag(tag, mode) {
        modes.push([tag, mode]);
      },
      revalidatePath() {},
    },
  );
  const server = await startReceiverServer(handler);

  try {
    const revalidator = createRevalidator({ url: server.url, secret: "k" });
    const { afterDelete } = revalidator.hooks("products", {
      tags: ({ doc }) => ["catalog", `product:${doc.slug}`],
    });

    await afterDelete[0]({
      doc: { id: 1, slug: "میز" },
      req: makeReq(),
      collection: { slug: "products" },
    });
    await revalidator.flush();

    assert.deepEqual(modes, [
      ["catalog", "max"],
      ["product:میز", { expire: 0 }],
    ]);
  } finally {
    await server.close();
  }
});
