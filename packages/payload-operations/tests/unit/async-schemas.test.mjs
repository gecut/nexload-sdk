import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { z } from "zod";

import { createOperationsClient } from "../../dist/client/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { createPayloadEndpoints } from "../../dist/server/index.js";
import { postEndpoint } from "./helpers.mjs";

const REFUSED = {
  message: "Operation \"users.check\" has an asynchronous schema. Set async: true in operation().",
  name: "TypeError",
};

// The CommonJS build of Zod is a second copy: none of its classes is a class of the first.
const secondZod = createRequire(import.meta.url)("zod");

// Zod reports a promise in a compiled object parser in another way than at the top level, so each
// kind of asynchronous schema is tried alone and inside the containers that an operation uses.
function asyncSchemas(zod) {
  const codec = () => zod.codec(zod.string(), zod.string(), {
    decode: async (value) => value,
    encode: async (value) => value,
  });
  const refinement = () => zod.string().refine(async () => true);

  return [
    ["a refinement", refinement(), "a"],
    ["a codec", codec(), "a"],
    ["an object with a refinement", zod.object({ a: refinement() }), { a: "a" }],
    ["an object with a codec", zod.object({ a: codec() }), { a: "a" }],
    ["an object with an optional codec", zod.object({ a: codec().optional() }), { a: "a" }],
    ["a strict object with a codec", zod.strictObject({ a: codec() }), { a: "a" }],
    ["a loose object with a codec", zod.looseObject({ a: codec() }), { a: "a", b: 1 }],
    ["a nested object with a codec", zod.object({ a: zod.object({ b: codec() }) }), { a: { b: "a" } }],
    ["a list of objects with a codec", zod.object({ a: zod.array(zod.object({ b: codec() })) }), { a: [{ b: "a" }] }],
    [
      "a union of objects with a codec",
      zod.discriminatedUnion("kind", [zod.object({ a: codec(), kind: zod.literal("x") })]),
      { a: "a", kind: "x" },
    ],
  ];
}

// A transform has no encode direction, so it is tried only where a schema decodes.
function asyncTransforms(zod) {
  const transform = () => zod.string().transform(async (value) => value);

  return [
    ["a transform", transform(), "a"],
    ["an object with a transform", zod.object({ a: transform() }), { a: "a" }],
  ];
}

const encodingCases = [
  ...asyncSchemas(z),
  ...asyncSchemas(secondZod).map(([name, ...rest]) => [`${name} of a second Zod copy`, ...rest]),
];
const decodingCases = [
  ...encodingCases,
  ...asyncTransforms(z),
  ...asyncTransforms(secondZod).map(([name, ...rest]) => [`${name} of a second Zod copy`, ...rest]),
];

const isZodAsyncError = (error) => (
  error instanceof z.core.$ZodAsyncError || error instanceof secondZod.core.$ZodAsyncError
);

const passThrough = (schema) => ({ input: z.unknown(), output: schema });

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
  const post = postEndpoint(createPayloadEndpoints({
    access: { default: () => true },
    handlers: { users: { check: handler } },
    operations: { users: { check: operation(definition) } },
  }), "/operations/users/check");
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
  assert.ok(isZodAsyncError(calls[0].err.cause));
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

test("the second Zod copy has its own classes", () => {
  assert.notEqual(secondZod.core.$ZodAsyncError, z.core.$ZodAsyncError);
});

for (const [name, schema, value] of decodingCases) {
  test(`async input without async: true is refused before the request: ${name}`, async () => {
    const { client, sent } = createClient(
      { input: schema, output: z.string() },
      () => Response.json("a")
    );

    await assert.rejects(client.users.check(value), (error) => {
      assert.ok(error instanceof TypeError);
      assert.equal(error.message, REFUSED.message);
      assert.ok(isZodAsyncError(error.cause));

      return true;
    });
    assert.equal(sent.length, 0);
  });

  test(`async input without async: true is a logged 500 on the server: ${name}`, async () => {
    let handled = 0;
    const result = await callServer({ input: schema, output: z.string() }, async () => {
      handled += 1;

      return "a";
    }, JSON.stringify(value));

    assertServerRefusal(result);
    assert.equal(handled, 0);
  });

  test(`the client names the async schema as the cause of an answer it cannot decode: ${name}`, async () => {
    const definition = {
      errors: { TAKEN: { data: schema, message: "Taken", status: 409 } },
      input: z.string(),
      output: schema,
    };
    const answers = [
      ["INTERNAL_SERVER_ERROR", 500, () => Response.json(value)],
      // A failed answer keeps its HTTP status.
      ["CONFLICT", 409, () => Response.json(
        { code: "TAKEN", data: value, defined: true, message: "Taken", status: 409 }, { status: 409 }
      )],
    ];

    for (const [code, status, answer] of answers) {
      const { client } = createClient(definition, answer);

      await assert.rejects(client.users.check("a"), (error) => {
        assert.equal(error.code, code);
        assert.equal(error.status, status);
        assert.equal(error.defined, false);
        assert.equal(error.cause.message, REFUSED.message);

        return true;
      });
    }
  });
}

for (const [name, schema, value] of encodingCases) {
  test(`async output without async: true is a logged 500 on the server: ${name}`, async () => {
    assertServerRefusal(await callServer(passThrough(schema), async () => value));
  });

  test(`async error data without async: true is a logged 500 on the server: ${name}`, async () => {
    assertServerRefusal(await callServer(
      {
        errors: { TAKEN: { data: schema, message: "Taken", status: 409 } },
        input: z.string(),
        output: z.string(),
      },
      async ({ errors }) => {
        throw errors.TAKEN({ data: value });
      }
    ));
  });
}

test("a synchronous schema that throws keeps its own error", async () => {
  const failure = new TypeError("lookup failed");
  const throwing = z.object({
    a: z.codec(z.string(), z.string(), {
      decode: (value) => value,
      encode: () => {
        throw failure;
      },
    }),
  });
  const { calls, response } = await callServer(passThrough(throwing), async () => ({ a: "a" }));

  assert.equal(response.status, 500);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].err, failure);
});

test("a synchronous schema runs once per call, also when it refuses the value or throws", async () => {
  let runs = 0;
  const counted = z.object({
    a: z.string().refine((value) => {
      runs += 1;

      if (value === "throw") {
        throw new Error("lookup failed");
      }

      return value === "good";
    }),
  });

  for (const value of ["good", "bad", "throw"]) {
    runs = 0;
    await callServer(passThrough(counted), async () => ({ a: value }));
    assert.equal(runs, 1, value);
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
  const post = postEndpoint(createPayloadEndpoints({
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
  }), "/operations/users/check");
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
