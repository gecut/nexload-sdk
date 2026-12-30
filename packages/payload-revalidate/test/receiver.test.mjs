import assert from "node:assert/strict";
import { test } from "node:test";

import { createTestLogger } from "@nexload-sdk/logger/testing";

import {
  SIGNATURE_HEADER,
  signRevalidateRequest,
  TIMESTAMP_HEADER,
} from "../dist/index.js";
import { createHandler } from "../dist/next/handler.js";
import { createRevalidateHandler } from "../dist/next/index.js";

function makeDeps() {
  const tagCalls = [];
  const modeCalls = [];
  const pathCalls = [];

  return {
    deps: {
      revalidateTag(tag, mode) {
        tagCalls.push(tag);
        modeCalls.push([tag, mode]);
      },
      revalidatePath(path, type) {
        pathCalls.push(type !== undefined ? { path, type } : { path });
      },
    },
    tagCalls,
    modeCalls,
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

function makeUnsignedRequest(body) {
  return new Request("http://localhost/api/revalidate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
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

test("rejects a content-length above 8192 with 413 before it reads the body", async () => {
  const { deps, tagCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);
  const send = (contentLength) => {
    const request = new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(contentLength),
      },
      body: JSON.stringify({ tags: ["products"] }),
    });

    return handler(request).then(({ status }) => [status, request.bodyUsed]);
  };

  assert.deepEqual(await send(8193), [413, false]);
  assert.equal(tagCalls.length, 0);
  assert.deepEqual(await send(8192), [200, true]);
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

test("expire goes to the cache as { expire: 0 }, the other tags as max, each tag once", async () => {
  const { deps, modeCalls } = makeDeps();
  const { logger, entries } = createTestLogger();
  const handler = createHandler({ allowUnsigned: true, logger }, deps);
  const tags = ["catalog", "product:a", "product:a"];

  const res = await handler(
    makeUnsignedRequest({ tags, paths: [], expire: ["product:a"] }),
  );

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    revalidated: { tags, paths: [], expire: ["product:a"] },
  });
  assert.deepEqual(modeCalls, [
    ["catalog", "max"],
    ["product:a", { expire: 0 }],
  ]);
  assert.equal(
    entries.find((e) => e.event === "revalidate.request.handled").expireCount,
    1,
  );
});

test("a later max does not bring an expired tag back", async () => {
  const { deps, modeCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);

  await handler(
    makeUnsignedRequest({ tags: ["product:a"], expire: ["product:a"] }),
  );
  modeCalls.length = 0;

  const res = await handler(
    makeUnsignedRequest({ tags: ["product:a", "catalog"] }),
  );

  assert.deepEqual(modeCalls, [
    ["product:a", { expire: 0 }],
    ["catalog", "max"],
  ]);
  assert.deepEqual((await res.json()).revalidated.expire, ["product:a"]);
});

test("the memory of expired tags has no time limit", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });

  const { deps, modeCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);

  await handler(
    makeUnsignedRequest({ tags: ["product:a"], expire: ["product:a"] }),
  );
  t.mock.timers.tick(400 * 86_400_000);
  modeCalls.length = 0;
  await handler(makeUnsignedRequest({ tags: ["product:a"] }));
  assert.deepEqual(modeCalls, [["product:a", { expire: 0 }]]);
});

test("a handler with its own cache functions has its own memory", async () => {
  const first = makeDeps();
  const second = makeDeps();

  await createHandler(
    { allowUnsigned: true },
    first.deps,
  )(makeUnsignedRequest({ tags: ["product:a"], expire: ["product:a"] }));
  await createHandler(
    { allowUnsigned: true },
    second.deps,
  )(makeUnsignedRequest({ tags: ["product:a"] }));
  assert.deepEqual(second.modeCalls, [["product:a", "max"]]);
});

test("the memory of expired tags holds the last 1000 tags", async () => {
  const { deps, modeCalls } = makeDeps();
  const handler = createHandler({ allowUnsigned: true }, deps);
  const expireTag = (tag) =>
    handler(makeUnsignedRequest({ tags: [tag], expire: [tag] }));
  const modesOfMax = async (tags) => {
    modeCalls.length = 0;
    await handler(makeUnsignedRequest({ tags }));

    return modeCalls.map(([, mode]) => mode);
  };

  for (let i = 0; i < 1000; i++) {
    await expireTag(`tag:${i}`);
  }

  // A tag that expires again counts as new, so tag 1 is now the oldest one.
  await expireTag("tag:0");
  assert.deepEqual(await modesOfMax(["tag:0", "tag:1"]), [
    { expire: 0 },
    { expire: 0 },
  ]);

  await expireTag("tag:1000");
  assert.deepEqual(await modesOfMax(["tag:0", "tag:1", "tag:2", "tag:1000"]), [
    { expire: 0 },
    "max",
    { expire: 0 },
    { expire: 0 },
  ]);
});

for (const [body, reason] of [
  ['{"tags":["product:a"],"expire":"product:a"}', "invalid_expire"],
  ['{"tags":["product:a"],"expire":[1]}', "invalid_expire"],
  ['{"tags":["product:a"],"expire":["other"]}', "invalid_expire"],
  ['{"tags":["product:a"],"expire":{}}', "invalid_expire"],
  ['{"paths":[{"path":"/a"}],"expire":["product:a"]}', "invalid_expire"],
  ['{"tags":"a"}', "invalid_tags"],
  ['{"tags":[1]}', "invalid_tags"],
  ['{"paths":{}}', "invalid_paths"],
  ['{"paths":[{}]}', "invalid_paths"],
  ['{"paths":[{"path":"/a","type":"x"}]}', "invalid_paths"],
  ["[]", "invalid_payload"],
  ["null", "invalid_payload"],
]) {
  test(`${body} gives 400 ${reason} and zero cache calls`, async () => {
    const { deps, tagCalls, pathCalls } = makeDeps();
    const handler = createHandler({ allowUnsigned: true }, deps);
    const res = await handler(makeUnsignedRequest(body));

    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: reason });
    assert.equal(tagCalls.length, 0);
    assert.equal(pathCalls.length, 0);
  });
}

test("a body stream that fails gives 400 unreadable_body and one warning", async () => {
  const { deps, tagCalls, pathCalls } = makeDeps();
  const { logger, entries } = createTestLogger();
  const handler = createHandler({ allowUnsigned: true, logger }, deps);
  let pulls = 0;

  const res = await handler(
    new Request("http://localhost/api/revalidate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: new ReadableStream({
        pull(controller) {
          if (pulls++ === 0) {
            controller.enqueue(new TextEncoder().encode('{"tags":["a"'));
          } else {
            controller.error(new Error("socket closed"));
          }
        },
      }),
      duplex: "half",
    }),
  );

  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "unreadable_body" });
  assert.equal(tagCalls.length, 0);
  assert.equal(pathCalls.length, 0);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].event, "revalidate.request.rejected");
  assert.equal(entries[0].outcome, "unreadable_body");
  assert.equal(entries[0].err.message, "socket closed");
});
