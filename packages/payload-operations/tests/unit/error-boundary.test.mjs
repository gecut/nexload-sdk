import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { CMSOperationError } from "../../dist/errors/index.js";
import { createPayloadEndpoints } from "../../dist/server/index.js";
import { postEndpoint } from "./helpers.mjs";

// The copy that writes the logs of Payload, with its own way to serialize an error.
const { pino } = createRequire(fileURLToPath(import.meta.resolve("payload")))("pino");

const errors = {
  NAME_TAKEN: { message: "Name is taken", status: 409 },
  OUT_OF_STOCK: { data: z.object({ available: z.int() }), message: "Out of stock", status: 409 },
};

/** Calls the operation `greet` of a set of its own. `lines` holds what Payload's logger would write. */
async function call({
  access = () => true,
  body = { name: "a" },
  definition = {},
  handler = () => ({ message: "ok" }),
} = {}) {
  const calls = [];
  const lines = [];
  const writer = pino({}, { write: (line) => lines.push(line) });
  const post = postEndpoint(createPayloadEndpoints({
    access: { default: access },
    handlers: { greet: handler },
    operations: defineCMSOperations({
      greet: operation({
        errors,
        input: z.object({ name: z.string() }),
        output: z.object({ message: z.string() }),
        ...definition,
      }),
    }),
  }), "/operations/greet");
  const response = await post.handler({
    headers: new Headers({ "content-type": "application/json" }),
    payload: {
      config: {},
      logger: {
        error: (fields, message) => {
          calls.push({ fields, message });
          writer.error(fields, message);
        },
      },
    },
    text: async () => JSON.stringify(body),
    user: null,
  });

  return { calls, lines, response, text: await response.text() };
}

function throwing(error) {
  return () => {
    throw error;
  };
}

const internalErrorText = "{\"code\":\"INTERNAL_SERVER_ERROR\",\"defined\":false,\"message\":\"Internal Server Error\",\"status\":500}";

function assertLoggedFailure({ calls, response, text }) {
  assert.equal(response.status, 500);
  assert.equal(text, internalErrorText);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].message, "Operation failed");
  assert.equal(calls[0].fields.event, "payload_operations.operation.failed");
}

for (const [code, status] of [
  ["BAD_REQUEST", 400],
  ["PAYLOAD_TOO_LARGE", 413],
  ["UNSUPPORTED_MEDIA_TYPE", 415],
  ["NOT_FOUND", 404],
]) {
  for (const source of ["handler", "access"]) {
    test(`an undeclared ${code} of the ${source} becomes a logged 500`, async () => {
      const error = new CMSOperationError({
        code,
        data: { secret: "data-of-the-upstream" },
        defined: false,
        message: "upstream detail",
        status,
      });
      const result = await call({ [source]: throwing(error) });

      assertLoggedFailure(result);
      assert.equal(result.calls[0].fields.err.message, `Error "${code}" (status ${status}) was kept from the caller`);
      assert.equal(result.calls[0].fields.err.cause, error);
      assert.match(result.lines[0], /upstream detail/u);
      assert.doesNotMatch(result.lines[0], /data-of-the-upstream/u);
    });
  }
}

test("a declared error of the access function keeps its status", async () => {
  const { calls, response } = await call({
    access: throwing(new CMSOperationError({ code: "NAME_TAKEN", defined: true, message: "Name is taken", status: 409 })),
  });

  assert.equal(response.status, 409);
  assert.equal(calls.length, 0);
});

test("output that JSON cannot hold answers 500 and is logged once", async () => {
  const result = await call({
    definition: { output: z.object({ total: z.bigint() }) },
    handler: () => ({ total: 1n }),
  });

  assertLoggedFailure(result);
  assert.match(result.calls[0].fields.err.message, /BigInt/u);
});

test("an operation error that the output schema throws is a server failure", async () => {
  const error = new CMSOperationError({ code: "NAME_TAKEN", defined: true, message: "Name is taken", status: 409 });
  const result = await call({
    definition: { output: z.codec(z.string(), z.string(), { decode: (value) => value, encode: throwing(error) }) },
    handler: () => "a",
  });

  assertLoggedFailure(result);
  assert.equal(result.calls[0].fields.err.cause, error);
});

test("error data that JSON cannot hold answers 500 and is logged once", async () => {
  const result = await call({
    definition: { errors: { TOO_MANY: { data: z.object({ total: z.bigint() }), message: "Too many", status: 409 } } },
    handler: ({ errors: factories }) => {
      throw factories.TOO_MANY({ data: { total: 1n } });
    },
  });

  assertLoggedFailure(result);
  assert.equal(result.calls[0].fields.err.message, "Error \"TOO_MANY\" (status 409) could not be sent: JSON cannot hold its data");
  assert.match(result.calls[0].fields.err.cause.message, /BigInt/u);
});

for (const value of [undefined, null]) {
  for (const source of ["handler", "access"]) {
    test(`the log says that the ${source} threw ${value}`, async () => {
      const result = await call({ [source]: throwing(value) });

      assertLoggedFailure(result);
      assert.equal(result.calls[0].fields.err.message, `The operation threw ${value}`);
    });
  }
}

test("a thrown value that cannot be read is a logged 500", async () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();

  for (const options of [
    { access: throwing(proxy) },
    { handler: throwing(proxy) },
    {
      definition: { output: z.codec(z.string(), z.string(), { decode: (value) => value, encode: throwing(proxy) }) },
      handler: () => "a",
    },
  ]) {
    const { response, text } = await call(options);

    assert.equal(response.status, 500);
    assert.equal(text, internalErrorText);
  }
});

for (const [name, expected, options] of [
  ["a success", "{\"message\":\"ok\"}", {}],
  [
    "a defined error without data",
    "{\"code\":\"NAME_TAKEN\",\"defined\":true,\"message\":\"Name is taken\",\"status\":409}",
    {
      handler: ({ errors: factories }) => {
        throw factories.NAME_TAKEN();
      },
    },
  ],
  [
    "a defined error with data",
    "{\"code\":\"OUT_OF_STOCK\",\"defined\":true,\"message\":\"Out of stock\",\"status\":409,\"data\":{\"available\":3}}",
    {
      handler: ({ errors: factories }) => {
        throw factories.OUT_OF_STOCK({ data: { available: 3 } });
      },
    },
  ],
  [
    "a refused access",
    "{\"code\":\"UNAUTHORIZED\",\"defined\":false,\"message\":\"Unauthorized\",\"status\":401}",
    { access: () => false },
  ],
  [
    "an invalid input",
    "{\"code\":\"INPUT_VALIDATION_FAILED\",\"defined\":false,\"message\":\"Input validation failed.\",\"status\":422,\"data\":{\"issues\":[{\"code\":\"invalid_type\",\"message\":\"Invalid input: expected string, received number\",\"path\":[\"name\"]}]}}",
    { body: { name: 1 } },
  ],
]) {
  test(`the JSON text of ${name} does not change`, async () => {
    const { calls, text } = await call(options);

    assert.equal(text, expected);
    assert.equal(calls.length, 0);
  });
}
