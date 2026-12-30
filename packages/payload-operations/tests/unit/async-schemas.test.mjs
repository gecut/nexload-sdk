import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createOperationsClient } from "../../dist/client/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { createPayloadEndpoints } from "../../dist/server/index.js";

const REFUSED = {
  message: "Operation \"users.check\" has an asynchronous schema. Set async: true in operation().",
  name: "TypeError",
};

const asyncString = () => z.string().refine(async () => true);

function createRequest({ body, logger } = {}) {
  return {
    headers: new Headers({ "content-type": "application/json" }),
    payload: { config: {}, logger },
    text: async () => body ?? "",
    user: null,
  };
}

async function callServer(definition, handler, body = "\"a\"") {
  const calls = [];
  const post = createPayloadEndpoints({
    access: { default: () => true },
    handlers: { users: { check: handler } },
    operations: { users: { check: operation(definition) } },
  }).find((endpoint) => endpoint.method === "post");
  const response = await post.handler(createRequest({
    body,
    logger: { error: (fields) => calls.push(fields) },
  }));

  return { calls, response };
}

function assertServerRefusal({ calls, response }) {
  assert.equal(response.status, 500);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].err.message, REFUSED.message);
  assert.equal(calls[0].err.name, REFUSED.name);
  assert.ok(calls[0].err.cause instanceof z.core.$ZodAsyncError);
}

function createClient(definition, answer) {
  const sent = [];
  const client = createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: async (url, init) => {
      sent.push({ init, url });

      return answer();
    },
    operations: defineCMSOperations({ users: { check: operation(definition) } }),
  });

  return { client, sent };
}

test("an async input schema without async: true is refused before the request", async () => {
  const { client, sent } = createClient(
    { input: asyncString(), output: z.string() },
    () => Response.json("a")
  );

  await assert.rejects(client.users.check("a"), (error) => {
    assert.ok(error instanceof TypeError);
    assert.equal(error.message, REFUSED.message);
    assert.ok(error.cause instanceof z.core.$ZodAsyncError);

    return true;
  });
  assert.equal(sent.length, 0);
});

test("an async input schema without async: true is a logged 500 on the server", async () => {
  let handled = 0;
  const result = await callServer({ input: asyncString(), output: z.string() }, async () => {
    handled += 1;

    return "a";
  });

  assertServerRefusal(result);
  assert.equal(handled, 0);
});

test("an async output schema without async: true is a logged 500 on the server", async () => {
  assertServerRefusal(await callServer(
    { input: z.string(), output: asyncString() },
    async () => "a"
  ));
});

test("an async error-data schema without async: true is a logged 500 on the server", async () => {
  assertServerRefusal(await callServer(
    {
      errors: { TAKEN: { data: asyncString(), message: "Taken", status: 409 } },
      input: z.string(),
      output: z.string(),
    },
    async ({ errors }) => {
      throw errors.TAKEN({ data: "a" });
    }
  ));
});

test("the client names the async schema as the cause of an answer it cannot decode", async () => {
  const definition = {
    errors: { TAKEN: { data: asyncString(), message: "Taken", status: 409 } },
    input: z.string(),
    output: asyncString(),
  };
  const answers = [
    () => Response.json("a"),
    () => Response.json({ code: "TAKEN", data: "a", defined: true, message: "Taken", status: 409 }, { status: 409 }),
  ];

  for (const answer of answers) {
    const { client } = createClient(definition, answer);

    await assert.rejects(client.users.check("a"), (error) => {
      assert.equal(error.code, "INTERNAL_SERVER_ERROR");
      assert.equal(error.cause.message, REFUSED.message);

      return true;
    });
  }
});

test("async: true runs asynchronous input, output and error-data schemas on both sides", async () => {
  const runs = { encode: 0, input: 0 };
  const later = z.codec(z.string(), z.string(), {
    decode: async (value) => value.slice("wire:".length),
    encode: async (value) => {
      runs.encode += 1;

      return `wire:${value}`;
    },
  });
  const operations = defineCMSOperations({
    users: {
      check: operation({
        async: true,
        errors: { TAKEN: { data: later, message: "Taken", status: 409 } },
        input: z.string().refine(async (value) => {
          runs.input += 1;

          return value !== "bad";
        }),
        output: later,
      }),
    },
  });
  const post = createPayloadEndpoints({
    access: { default: () => true },
    handlers: {
      users: {
        check: async ({ errors, input }) => {
          if (input === "taken") {
            throw errors.TAKEN({ data: "other" });
          }

          return input;
        },
      },
    },
    operations,
  }).find((endpoint) => endpoint.method === "post");
  const wire = [];
  const client = createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: async (url, init) => {
      const response = await post.handler(createRequest({ body: init.body }));
      wire.push(await response.clone().json());

      return response;
    },
    operations,
  });

  assert.equal(operations.users.check.async, true);
  assert.equal(await client.users.check("free"), "free");
  assert.equal(wire[0], "wire:free");
  assert.deepEqual(runs, { encode: 1, input: 2 }, "each side runs a schema once");

  await assert.rejects(client.users.check("taken"), { code: "TAKEN", data: "other", defined: true });
  assert.equal(wire[1].data, "wire:other");

  await assert.rejects(client.users.check("bad"), { code: "INPUT_VALIDATION_FAILED" });
  assert.equal(wire.length, 2);

  const refused = await post.handler(createRequest({ body: "\"bad\"" }));
  assert.equal(refused.status, 422);
});
