import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { createOperationsClient } from "../../dist/client/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { isCMSOperationError } from "../../dist/errors/index.js";
import { isTimeoutError } from "../../dist/plugins/timeout/index.js";

const operations = defineCMSOperations({
  read: operation({
    errors: {
      LIMITED: { data: z.object({ retryAfter: z.number() }), message: "Too many reads", status: 429 },
      NOT_FOUND: { message: "Not found", status: 404 },
    },
    input: z.void(),
    output: z.object({ id: z.string() }),
  }),
});

/** Calls `read` with `respond` as the server and resolves to what the call rejects with. */
async function failureOf(respond, { baseInit, callOptions } = {}) {
  const client = createOperationsClient({
    baseInit,
    baseURL: "https://cms.example.com/api",
    fetch: async () => respond(),
    operations,
  });

  try {
    await client.read(undefined, callOptions);
  } catch (error) {
    return error;
  }

  return assert.fail("The call must reject.");
}

function assertFailure(error, { code, status }) {
  assert.ok(isCMSOperationError(error), `expected an operation error, got ${error}`);
  assert.deepEqual(
    { code: error.code, data: error.data, defined: error.defined, status: error.status },
    { code, data: undefined, defined: false, status }
  );
}

const statusCodes = [
  [400, "BAD_REQUEST"],
  [401, "UNAUTHORIZED"],
  [403, "FORBIDDEN"],
  [404, "NOT_FOUND"],
  [405, "METHOD_NOT_SUPPORTED"],
  [408, "TIMEOUT"],
  [409, "CONFLICT"],
  [413, "PAYLOAD_TOO_LARGE"],
  [415, "UNSUPPORTED_MEDIA_TYPE"],
  [418, "BAD_REQUEST"],
  [429, "TOO_MANY_REQUESTS"],
  [499, "BAD_REQUEST"],
  [500, "INTERNAL_SERVER_ERROR"],
  [501, "NOT_IMPLEMENTED"],
  [502, "BAD_GATEWAY"],
  [503, "SERVICE_UNAVAILABLE"],
  [504, "GATEWAY_TIMEOUT"],
  [599, "INTERNAL_SERVER_ERROR"],
];

for (const [status, code] of statusCodes) {
  test(`a failure without an envelope keeps the HTTP status: ${status} is ${code}`, async () => {
    const error = await failureOf(() => new Response("<html>upstream-page</html>", {
      headers: { "Content-Type": "text/html" },
      status,
    }));

    assertFailure(error, { code, status });
    assert.equal(error.message, `The server answered with HTTP status ${status}.`);
    assert.ok(error.cause instanceof SyntaxError);
  });
}

test("a failure with an empty body keeps the HTTP status", async () => {
  assertFailure(await failureOf(() => new Response(null, { status: 503 })), { code: "SERVICE_UNAVAILABLE", status: 503 });
});

test("the answer of Payload for an unknown route is a 404", async () => {
  const body = { message: 'Route not found "/x"' };
  const error = await failureOf(() => Response.json(body, { status: 404 }));

  assertFailure(error, { code: "NOT_FOUND", status: 404 });
  assert.equal(error.message, "The server answered with HTTP status 404.");
  assert.deepEqual(error.cause, body);
});

test("a status that is not a failure status is a server error", async () => {
  const error = await failureOf(() => new Response(null, { status: 304 }));

  assertFailure(error, { code: "INTERNAL_SERVER_ERROR", status: 500 });
  assert.ok(error.cause instanceof SyntaxError);
});

for (const [name, respond] of [
  ["HTML", () => new Response("<html></html>", { status: 422 })],
  ["JSON", () => Response.json({ errors: ["no"] }, { status: 422 })],
]) {
  test(`a proxy's 422 is not an input validation failure: ${name}`, async () => {
    assertFailure(await failureOf(respond), { code: "BAD_REQUEST", status: 422 });
  });
}

const refusedEnvelopes = [
  ["its status differs from the HTTP status", { code: "NOT_FOUND", defined: true, message: "Not found", status: 404 }, 502, "BAD_GATEWAY"],
  ["its status differs and it is not a defined error", { code: "UNAUTHORIZED", defined: false, message: "Unauthorized", status: 401 }, 403, "FORBIDDEN"],
  ["the contract does not declare its code", { code: "GONE", defined: true, message: "Gone", status: 409 }, 409, "CONFLICT"],
  ["its code is an inherited name", { code: "toString", defined: true, message: "x", status: 409 }, 409, "CONFLICT"],
  ["the contract declares another status", { code: "NOT_FOUND", defined: true, message: "Not found", status: 401 }, 401, "UNAUTHORIZED"],
  ["its data does not fit the schema", { code: "LIMITED", data: { retryAfter: "soon" }, defined: true, message: "Too many reads", status: 429 }, 429, "TOO_MANY_REQUESTS"],
  ["the contract declares no data for it", { code: "NOT_FOUND", data: { a: 1 }, defined: true, message: "Not found", status: 404 }, 404, "NOT_FOUND"],
];

for (const [name, envelope, status, code] of refusedEnvelopes) {
  test(`an envelope is trusted only as far as it fits: ${name}`, async () => {
    const error = await failureOf(() => Response.json(envelope, { status }));

    assertFailure(error, { code, status });
    assert.deepEqual(error.cause, envelope);
  });
}

for (const envelope of [
  { code: "UNAUTHORIZED", defined: false, message: "Unauthorized", status: 401 },
  {
    code: "INPUT_VALIDATION_FAILED",
    data: { issues: [{ code: "invalid_type", message: "Invalid input", path: ["id"] }] },
    defined: false,
    message: "Input validation failed.",
    status: 422,
  },
]) {
  test(`an error of the server that is not defined passes through: ${envelope.code}`, async () => {
    const error = await failureOf(() => Response.json(envelope, { status: envelope.status }));

    assert.ok(isCMSOperationError(error));
    assert.deepEqual(
      { code: error.code, data: error.data, defined: error.defined, message: error.message, status: error.status },
      { data: undefined, ...envelope }
    );
  });
}

test("a declared error with another message is still that error", async () => {
  const error = await failureOf(() => Response.json(
    { code: "NOT_FOUND", defined: true, message: "Not found.", status: 404 }, { status: 404 }
  ));

  assert.equal(error.code, "NOT_FOUND");
  assert.equal(error.status, 404);
  assert.equal(error.defined, true);
  assert.equal(error.message, "Not found");
});

/** A response whose body sends a first chunk, runs `onRead`, and then breaks with what `onRead` returns. */
function brokenResponse(status, onRead) {
  return new Response(new ReadableStream({
    pull(controller) {
      controller.error(onRead());
    },
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"id":'));
    },
  }), { status });
}

for (const status of [200, 404]) {
  for (const [reasonName, reason] of [["the default reason", undefined], ["a custom reason", new Error("left the page")]]) {
    for (const place of ["callOptions", "baseInit"]) {
      test(`an abort while the body loads rejects with the caller's reason: ${status}, ${reasonName}, ${place}`, async () => {
        const controller = new AbortController();
        const error = await failureOf(() => brokenResponse(status, () => {
          controller.abort(reason);

          return controller.signal.reason;
        }), { [place]: { signal: controller.signal } });

        assert.equal(error, controller.signal.reason);
        assert.equal(isCMSOperationError(error), false);
      });
    }
  }
}

test("an abort wins over a body that is not JSON", async () => {
  const controller = new AbortController();
  const error = await failureOf(() => {
    controller.abort();

    return new Response("<html></html>", { status: 502 });
  }, { callOptions: { signal: controller.signal } });

  assert.equal(error, controller.signal.reason);
});

test("a timeout while the body loads is a timeout, for a failure status too", async () => {
  for (const status of [200, 500]) {
    const cause = new DOMException("The operation timed out.", "TimeoutError");
    const error = await failureOf(() => brokenResponse(status, () => cause));

    assert.equal(isTimeoutError(error), true);
    assertFailure(error, { code: "TIMEOUT", status: 408 });
    assert.equal(error.cause, cause);
  }
});

test("a broken body without an abort is a server error", async () => {
  const cause = new TypeError("terminated");
  const { signal } = new AbortController();
  const error = await failureOf(() => brokenResponse(200, () => cause), { callOptions: { signal } });

  assertFailure(error, { code: "INTERNAL_SERVER_ERROR", status: 500 });
  assert.equal(error.cause, cause);
});

test("a broken body of a failure keeps the HTTP status", async () => {
  const cause = new TypeError("terminated");
  const error = await failureOf(() => brokenResponse(503, () => cause));

  assertFailure(error, { code: "SERVICE_UNAVAILABLE", status: 503 });
  assert.equal(error.cause, cause);
});

test("an invalid output stays INTERNAL_SERVER_ERROR even when the signal is aborted later", async () => {
  const controller = new AbortController();
  const aborting = defineCMSOperations({
    read: operation({
      input: z.void(),
      output: z.string().refine(() => {
        controller.abort();

        return false;
      }),
    }),
  });
  const client = createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: async () => Response.json("x"),
    operations: aborting,
  });

  await assert.rejects(client.read(undefined, { signal: controller.signal }), (error) => {
    assertFailure(error, { code: "INTERNAL_SERVER_ERROR", status: 500 });

    return true;
  });
  assert.equal(controller.signal.aborted, true);
});

test("a timeout that a codec throws is an invalid output, not a timeout", async () => {
  const cause = new DOMException("Too slow.", "TimeoutError");
  const client = createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: async () => Response.json("x"),
    operations: defineCMSOperations({
      read: operation({
        input: z.void(),
        output: z.codec(z.string(), z.string(), {
          decode: () => {
            throw cause;
          },
          encode: (value) => value,
        }),
      }),
    }),
  });

  await assert.rejects(client.read(), (error) => {
    assertFailure(error, { code: "INTERNAL_SERVER_ERROR", status: 500 });
    assert.equal(error.cause, cause);

    return true;
  });
});
