import assert from "node:assert/strict";
import { test } from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import {
  SIGNATURE_HEADER,
  signRevalidateRequest,
  TIMESTAMP_HEADER,
} from "../dist/index.mjs";
import { createHandler } from "../dist/next/handler.mjs";
import { createRevalidateHandler } from "../dist/next/index.mjs";

function makeDeps() {
  const tagCalls = [];
  const pathCalls = [];

  return {
    deps: {
      revalidateTag(tag) {
        tagCalls.push(tag);
      },
      revalidatePath(path, type) {
        pathCalls.push(type !== undefined ? { path, type } : { path });
      },
    },
    tagCalls,
    pathCalls,
  };
}

function makeSignedRequest(body, secret = "k", timestamp) {
  const signed = signRevalidateRequest({ body, secret, timestamp });

  return new Request("http://localhost/api/revalidate", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [TIMESTAMP_HEADER]: signed.timestamp,
      [SIGNATURE_HEADER]: signed.signature,
    },
    body,
  });
}

test("creation errors throw TypeError for invalid options", () => {
  const { deps } = makeDeps();
  const invalidCases = [
    undefined,
    {},
    { secret: undefined },
    { secret: "" },
    { secret: [] },
    { secret: ["valid", ""] },
    { secret: "k", allowUnsigned: true },
    { allowUnsigned: false },
  ];

  for (const options of invalidCases) {
    assert.throws(() => createHandler(options, deps), TypeError);
  }

  assert.throws(
    () => createRevalidateHandler({ secret: undefined }),
    TypeError,
  );
});

test("rejects non-POST with 405 and zero cache calls", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const { logger, entries } = createTestLogger();
  const handler = createHandler({ allowUnsigned: true, logger }, deps);

  const res = await handler(
    new Request("http://localhost/api/revalidate", { method: "GET" }),
  );

  assert.equal(res.status, 405);
  assert.deepEqual(await res.json(), { error: "method_not_allowed" });
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
  assert.ok(
    entries.some(
      (e) => e.event === "revalidate.request.rejected" && e.status === 405,
    ),
  );
});

test("rejects non-JSON content-type with 415", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ tags: ["products"] }),
    }),
  );

  assert.equal(res.status, 415);
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
});

test("rejects 8193-byte UTF-8 body with 413 (measured in bytes, not .length)", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);

  // "م" is 2 UTF-8 bytes; 4090 chars = 8180 bytes, plus '{"tags":["' (10) + '"]}' (3) = 8193 bytes.
  const payload = JSON.stringify({ tags: ["م".repeat(4090)] });

  assert.ok(payload.length < 8192);
  assert.equal(Buffer.byteLength(payload, "utf8"), 8193);

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
    }),
  );

  assert.equal(res.status, 413);
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
});

test("rejects request with no body with 400", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "content-type": "application/json" },
    }),
  );

  assert.equal(res.status, 400);
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
});

test("cancels streaming body and rejects with 413 as soon as 8192 bytes are exceeded", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);
  let cancelled = false;

  const stream = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(4096));
    },
    cancel() {
      cancelled = true;
    },
  });

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    }),
  );

  assert.equal(res.status, 413);
  assert.equal(cancelled, true);
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
});

test("rejects cloned oversized streaming request without content-length with 413 and finishes", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);

  const stream = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(4096));
    },
  });

  const original = new Request("http://localhost/api/revalidate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: stream,
    duplex: "half",
  });

  const cloned = original.clone();
  const res = await handler(original);

  assert.equal(res.status, 413);
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
  await cloned.body?.cancel();
});

test("rejects bad signature and stale timestamp with 401", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const handler = createHandler({ secret: "k" }, deps);
  const body = JSON.stringify({ tags: ["products"] });

  const badSigRes = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [TIMESTAMP_HEADER]: String(Math.floor(Date.now() / 1000)),
        [SIGNATURE_HEADER]: "invalid-sig",
      },
      body,
    }),
  );

  assert.equal(badSigRes.status, 401);

  const staleTs = Math.floor(Date.now() / 1000) - 61;
  const staleRes = await handler(makeSignedRequest(body, "k", staleTs));

  assert.equal(staleRes.status, 401);
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
});

test("rejects invalid JSON, empty batch, and 51 targets with 400", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const handler = createHandler({ secret: "k" }, deps);

  const invalidJsonRes = await handler(makeSignedRequest("{bad json"));

  assert.equal(invalidJsonRes.status, 400);

  const emptyRes = await handler(
    makeSignedRequest(JSON.stringify({ tags: [], paths: [] })),
  );

  assert.equal(emptyRes.status, 400);

  const tooManyTags = Array.from({ length: 51 }, (_, i) => `tag:${i}`);
  const tooManyRes = await handler(
    makeSignedRequest(JSON.stringify({ tags: tooManyTags })),
  );

  assert.equal(tooManyRes.status, 400);
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
});

test("one invalid target rejects the entire batch with zero cache calls", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tags: ["ok", "bad tag"] }),
    }),
  );

  assert.equal(res.status, 400);
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
});

test("allowUnsigned accepts unsigned request and returns 200 with revalidated payload", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const { logger, entries } = createTestLogger();
  const handler = createHandler({ allowUnsigned: true, logger }, deps);

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-trace-id": "trace-receiver-1",
      },
      body: JSON.stringify({
        tags: ["products", "product:fa:میز"],
        paths: [
          { path: "/shop/%D9%85%DB%8C%D8%B2", type: "page" },
          { path: "/shop/[slug]", type: "layout" },
        ],
      }),
    }),
  );

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    revalidated: {
      tags: ["products", "product:fa:میز"],
      paths: [
        { path: "/shop/%D9%85%DB%8C%D8%B2", type: "page" },
        { path: "/shop/[slug]", type: "layout" },
      ],
    },
  });
  assert.deepEqual(tagCalls, ["products", "product:fa:میز"]);
  assert.deepEqual(pathCalls, [
    { path: "/shop/%D9%85%DB%8C%D8%B2", type: "page" },
    { path: "/shop/[slug]", type: "layout" },
  ]);

  const handled = entries.find((e) => e.event === "revalidate.request.handled");

  assert.ok(handled);
  assert.equal(handled.traceId, "trace-receiver-1");
  assert.equal(handled.tagCount, 2);
  assert.equal(handled.pathCount, 2);
});

test("cache dep throwing returns 500 cache_error and logs", async () => {
  const { logger, entries } = createTestLogger();
  const handler = createHandler(
    { allowUnsigned: true, logger },
    {
      revalidateTag() {
        throw new Error("boom");
      },
      revalidatePath() {},
    },
  );

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tags: ["a"] }),
    }),
  );

  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: "cache_error" });
  const entry = entries.find((e) => e.event === "revalidate.request.failed");
  assert.ok(entry);
  assert.equal(entry.outcome, "cache_error");
  assert.equal(entry.tagCount, 1);
  assert.equal(entry.pathCount, 0);
});

test("percent-malformed path is rejected with 400 unsafe_target", async () => {
  const { deps, pathCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paths: [{ path: "/a%zz" }] }),
    }),
  );

  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "unsafe_target" });
  assert.equal(pathCalls.length, 0);
});
