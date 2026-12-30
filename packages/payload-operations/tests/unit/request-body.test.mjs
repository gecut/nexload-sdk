import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import {
  createPayloadEndpoints,
  DEFAULT_MAX_BODY_BYTES,
} from "../../dist/server/index.js";
import { postEndpoint } from "./helpers.mjs";

function createFakeRequest({
  body,
  bodyStream,
  headers = {},
  text,
  user = null,
} = {}) {
  const reqHeaders = new Headers({
    "content-type": "application/json",
    ...headers,
  });

  const req = {
    headers: reqHeaders,
    payload: {
      config: {},
    },
    user,
  };

  if (bodyStream !== undefined) {
    req.body = bodyStream;
  }

  if (text !== undefined) {
    req.text = text;
  } else if (body !== undefined) {
    req.text = async () => (typeof body === "string" ? body : JSON.stringify(body));
  } else {
    req.text = async () => "";
  }

  return req;
}

const operations = defineCMSOperations({
  greet: operation({
    input: z.object({ name: z.string() }),
    output: z.object({ message: z.string() }),
  }),
  ping: operation({
    input: z.void(),
    output: z.object({ ok: z.boolean() }),
  }),
});

test("DEFAULT_MAX_BODY_BYTES is exported from ./server and equals 1_048_576", () => {
  assert.equal(DEFAULT_MAX_BODY_BYTES, 1_048_576);
});

test("Content-Length 2000000 returns 413 PAYLOAD_TOO_LARGE and handler is not called without reading body", async () => {
  let handlerCalled = false;
  let bodyRead = false;

  const endpoints = createPayloadEndpoints({
    access: {
      default: () => true,
    },
    handlers: {
      greet: async () => {
        handlerCalled = true;
        return { message: "ok" };
      },
      ping: async () => ({ ok: true }),
    },
    operations,
  });

  const post = postEndpoint(endpoints, "/operations/greet");
  assert.ok(post);

  const req = createFakeRequest({
    headers: {
      "content-length": "2000000",
    },
    text: async () => {
      bodyRead = true;
      return JSON.stringify({ name: "Alice" });
    },
  });

  const response = await post.handler(req);

  assert.equal(response.status, 413);
  const data = await response.json();
  assert.equal(data.code, "PAYLOAD_TOO_LARGE");
  assert.equal(data.status, 413);
  assert.equal(handlerCalled, false);
  assert.equal(bodyRead, false);
});

test("streamed ReadableStream body with no Content-Length (2 MiB in 64 KiB chunks) returns 413 and cancels stream before last chunk", async () => {
  let handlerCalled = false;
  let cancelled = false;
  let chunksSent = 0;
  const totalChunks = 32; // 32 * 64 KiB = 2 MiB
  const chunkSize = 64 * 1024;
  const chunk = new Uint8Array(chunkSize);

  const stream = new ReadableStream({
    cancel() {
      cancelled = true;
    },
    pull(controller) {
      if (chunksSent < totalChunks) {
        chunksSent++;
        controller.enqueue(chunk);
      } else {
        controller.close();
      }
    },
  });

  const endpoints = createPayloadEndpoints({
    access: {
      default: () => true,
    },
    handlers: {
      greet: async () => {
        handlerCalled = true;
        return { message: "ok" };
      },
      ping: async () => ({ ok: true }),
    },
    operations,
  });

  const post = postEndpoint(endpoints, "/operations/greet");
  assert.ok(post);

  const req = createFakeRequest({
    bodyStream: stream,
  });

  const response = await post.handler(req);

  assert.equal(response.status, 413);
  const data = await response.json();
  assert.equal(data.code, "PAYLOAD_TOO_LARGE");
  assert.equal(data.status, 413);
  assert.equal(handlerCalled, false);
  assert.equal(cancelled, true);
  assert.ok(
    chunksSent < totalChunks,
    `Expected stream to be cancelled before last chunk, but sent ${chunksSent}/${totalChunks}`
  );
});

test("maxBodyBytes: 10 with an 11-byte JSON body returns 413 PAYLOAD_TOO_LARGE", async () => {
  let handlerCalled = false;

  const endpoints = createPayloadEndpoints({
    access: {
      default: () => true,
    },
    handlers: {
      greet: async () => {
        handlerCalled = true;
        return { message: "ok" };
      },
      ping: async () => ({ ok: true }),
    },
    maxBodyBytes: 10,
    operations,
  });

  const post = postEndpoint(endpoints, "/operations/greet");
  assert.ok(post);

  // Exact 11-byte body: '{"a":"123"}' has byte length 11
  const body11 = '{"a":"123"}';
  assert.equal(Buffer.byteLength(body11, "utf8"), 11);

  // 1. Test via ReadableStream
  const chunk = new TextEncoder().encode(body11);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(chunk);
      controller.close();
    },
  });

  const reqStream = createFakeRequest({
    bodyStream: stream,
  });

  const streamResponse = await post.handler(reqStream);
  assert.equal(streamResponse.status, 413);
  const streamData = await streamResponse.json();
  assert.equal(streamData.code, "PAYLOAD_TOO_LARGE");
  assert.equal(streamData.status, 413);
  assert.equal(handlerCalled, false);

  // 2. Test via text() fallback
  const reqText = createFakeRequest({
    body: body11,
  });

  const textResponse = await post.handler(reqText);
  assert.equal(textResponse.status, 413);
  const textData = await textResponse.json();
  assert.equal(textData.code, "PAYLOAD_TOO_LARGE");
  assert.equal(textData.status, 413);
  assert.equal(handlerCalled, false);
});

test("maxBodyBytes 0 and -1 throw TypeError at creation", () => {
  assert.throws(
    () => createPayloadEndpoints({
      access: { default: () => true },
      handlers: {
        greet: async () => ({ message: "ok" }),
        ping: async () => ({ ok: true }),
      },
      maxBodyBytes: 0,
      operations,
    }),
    {
      name: "TypeError",
    }
  );

  assert.throws(
    () => createPayloadEndpoints({
      access: { default: () => true },
      handlers: {
        greet: async () => ({ message: "ok" }),
        ping: async () => ({ ok: true }),
      },
      maxBodyBytes: -1,
      operations,
    }),
    {
      name: "TypeError",
    }
  );

  assert.throws(
    () => createPayloadEndpoints({
      access: { default: () => true },
      handlers: {
        greet: async () => ({ message: "ok" }),
        ping: async () => ({ ok: true }),
      },
      maxBodyBytes: 1.5,
      operations,
    }),
    {
      name: "TypeError",
    }
  );

  assert.throws(
    () => createPayloadEndpoints({
      access: { default: () => true },
      handlers: {
        greet: async () => ({ message: "ok" }),
        ping: async () => ({ ok: true }),
      },
      maxBodyBytes: "100",
      operations,
    }),
    {
      name: "TypeError",
    }
  );
});

test("non-JSON Content-Type returns 415 UNSUPPORTED_MEDIA_TYPE", async () => {
  let handlerCalled = false;

  const endpoints = createPayloadEndpoints({
    access: {
      default: () => true,
    },
    handlers: {
      greet: async () => {
        handlerCalled = true;
        return { message: "ok" };
      },
      ping: async () => ({ ok: true }),
    },
    operations,
  });

  const post = postEndpoint(endpoints, "/operations/greet");
  assert.ok(post);

  const req = createFakeRequest({
    body: "hello world",
    headers: {
      "content-type": "text/plain",
    },
  });

  const response = await post.handler(req);

  assert.equal(response.status, 415);
  const data = await response.json();
  assert.equal(data.code, "UNSUPPORTED_MEDIA_TYPE");
  assert.equal(data.status, 415);
  assert.equal(handlerCalled, false);
});

test("malformed JSON body returns 400 BAD_REQUEST", async () => {
  let handlerCalled = false;

  const endpoints = createPayloadEndpoints({
    access: {
      default: () => true,
    },
    handlers: {
      greet: async () => {
        handlerCalled = true;
        return { message: "ok" };
      },
      ping: async () => ({ ok: true }),
    },
    operations,
  });

  const post = postEndpoint(endpoints, "/operations/greet");
  assert.ok(post);

  const req = createFakeRequest({
    body: "{invalid json",
    headers: {
      "content-type": "application/json",
    },
  });

  const response = await post.handler(req);

  assert.equal(response.status, 400);
  const data = await response.json();
  assert.equal(data.code, "BAD_REQUEST");
  assert.equal(data.status, 400);
  assert.equal(handlerCalled, false);
});

test("a small valid JSON body reaches the handler", async () => {
  let handlerCalled = false;

  const endpoints = createPayloadEndpoints({
    access: {
      default: () => true,
    },
    handlers: {
      greet: async ({ input }) => {
        handlerCalled = true;
        return { message: `Hello ${input.name}` };
      },
      ping: async () => ({ ok: true }),
    },
    operations,
  });

  const post = postEndpoint(endpoints, "/operations/greet");
  assert.ok(post);

  // 1. With stream
  const chunk = new TextEncoder().encode(JSON.stringify({ name: "Alice" }));
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(chunk);
      controller.close();
    },
  });

  const reqStream = createFakeRequest({
    bodyStream: stream,
  });

  const streamResponse = await post.handler(reqStream);
  assert.equal(streamResponse.status, 200);
  const streamData = await streamResponse.json();
  assert.deepEqual(streamData, { message: "Hello Alice" });
  assert.equal(handlerCalled, true);

  // 2. With text() fallback
  handlerCalled = false;
  const reqText = createFakeRequest({
    body: { name: "Bob" },
  });

  const textResponse = await post.handler(reqText);
  assert.equal(textResponse.status, 200);
  const textData = await textResponse.json();
  assert.deepEqual(textData, { message: "Hello Bob" });
  assert.equal(handlerCalled, true);
});

test("empty body produces undefined input", async () => {
  let receivedInput = "not-called";

  const endpoints = createPayloadEndpoints({
    access: {
      default: () => true,
    },
    handlers: {
      greet: async () => ({ message: "ok" }),
      ping: async ({ input }) => {
        receivedInput = input;
        return { ok: true };
      },
    },
    operations,
  });

  const post = postEndpoint(endpoints, "/operations/ping");
  assert.ok(post);

  const req = createFakeRequest({
    body: "",
  });

  const response = await post.handler(req);
  assert.equal(response.status, 200);
  assert.equal(receivedInput, undefined);
});

test("unsupported stream chunk type (plain object) returns 400 BAD_REQUEST", async () => {
  let handlerCalled = false;
  const endpoints = createPayloadEndpoints({
    access: {
      default: () => true,
    },
    handlers: {
      greet: async () => {
        handlerCalled = true;
        return { message: "ok" };
      },
      ping: async () => ({ ok: true }),
    },
    operations,
  });

  const post = postEndpoint(endpoints, "/operations/greet");
  assert.ok(post);

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue({ plain: "object" });
      controller.close();
    },
  });

  const req = createFakeRequest({
    bodyStream: stream,
  });

  const response = await post.handler(req);
  assert.equal(response.status, 400);
  const data = await response.json();
  assert.equal(data.code, "BAD_REQUEST");
  assert.equal(data.message, "Unsupported request body chunk.");
  assert.equal(handlerCalled, false);
});

/** Calls the operation `greet` with a real `Request`, as a host passes it on. `patch` changes the request first. */
async function greet({ access = () => true, body, contentType = "application/json", patch = () => {} }) {
  const calls = [];
  const names = [];
  const post = postEndpoint(createPayloadEndpoints({
    access: { default: access },
    handlers: {
      greet: ({ input }) => {
        names.push(input.name);

        return { message: "ok" };
      },
      ping: () => ({ ok: true }),
    },
    operations,
  }), "/operations/greet");
  const req = new Request("https://cms.example.com/api/operations/greet", {
    body,
    duplex: "half",
    headers: contentType === null ? {} : { "Content-Type": contentType },
    method: "POST",
  });

  Object.assign(req, {
    payload: { config: {}, logger: { error: (fields) => calls.push(fields) } },
    user: null,
  });
  patch(req);

  const response = await post.handler(req);

  return { calls, data: await response.json(), names, status: response.status };
}

function streamOf(...chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }

      controller.close();
    },
  });
}

const aliceBody = JSON.stringify({ name: "Alice" });

const interruptedBodies = {
  "req.text() that rejects": () => ({
    body: aliceBody,
    patch: (req) => {
      Object.defineProperties(req, {
        body: { value: undefined },
        text: { value: async () => {
          throw new Error("aborted");
        } },
      });
    },
  }),
  "a stream that fails part-way": () => {
    let pulls = 0;

    return {
      body: new ReadableStream({
        pull(controller) {
          pulls += 1;

          if (pulls === 1) {
            controller.enqueue(new TextEncoder().encode("{\"name\":"));
          } else {
            controller.error(new Error("aborted"));
          }
        },
      }),
    };
  },
};

for (const [name, createOptions] of Object.entries(interruptedBodies)) {
  test(`a body that cannot be read answers 400 and is not logged: ${name}`, async () => {
    const { calls, data, names, status } = await greet(createOptions());

    assert.equal(status, 400);
    assert.deepEqual(data, {
      code: "BAD_REQUEST",
      defined: false,
      message: "Request body could not be read.",
      status: 400,
    });
    assert.deepEqual(names, []);
    assert.deepEqual(calls, []);
  });
}

test("a multi-byte character split across chunks arrives whole", async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ name: "سلام" }));
  const split = bytes.indexOf(0xD8) + 1;
  const { names, status } = await greet({ body: streamOf(bytes.slice(0, split), bytes.slice(split)) });

  assert.equal(status, 200);
  assert.deepEqual(names, ["سلام"]);
});

for (const [contentType, expected] of [
  ["application/json", 200],
  ["Application/JSON; charset=utf-8", 200],
  ["application/json ;charset=utf-8", 200],
  ["application/jsonp", 415],
  ["application/json-seq", 415],
  ["text/json", 415],
  [null, 415],
]) {
  test(`the media type ${contentType} answers ${expected}`, async () => {
    // Bytes, because a text body gives the request a media type of its own.
    const { calls, status } = await greet({ body: new TextEncoder().encode(aliceBody), contentType });

    assert.equal(status, expected);
    assert.deepEqual(calls, []);
  });
}

for (const [name, access] of [
  ["reads it", async ({ req }) => (await req.json()).name === "Alice"],
  ["keeps a reader on it", ({ req }) => Boolean(req.body.getReader())],
]) {
  test(`an access function that ${name} gets a clear failure`, async () => {
    const { calls, data, names, status } = await greet({ access, body: aliceBody });

    assert.equal(status, 500);
    assert.equal(data.code, "INTERNAL_SERVER_ERROR");
    assert.deepEqual(names, []);
    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].err.message,
      "The request body was already read before operation \"greet\". An access function must not read req; use req.clone() or check the input in the handler."
    );
  });
}

test("an access function may read a clone of the request", async () => {
  const { names, status } = await greet({
    access: async ({ req }) => (await req.clone().json()).name === "Alice",
    body: aliceBody,
  });

  assert.equal(status, 200);
  assert.deepEqual(names, ["Alice"]);
});
