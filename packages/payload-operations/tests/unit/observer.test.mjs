import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate, setTimeout } from "node:timers/promises";

import { z } from "zod";

import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { CMSOperationError } from "../../dist/errors/index.js";
import { createPayloadEndpoints } from "../../dist/server/index.js";
import { postEndpoint } from "./helpers.mjs";

const operations = defineCMSOperations({
  names: {
    greet: operation({
      errors: { NAME_TAKEN: { message: "Name is taken", status: 409 } },
      input: z.object({ name: z.string() }),
      output: z.object({ message: z.string() }).or(z.undefined()).or(z.bigint()),
    }),
  },
});

function createEndpoints({ access = () => true, handler = () => ({ message: "ok" }), ...options } = {}) {
  return createPayloadEndpoints({
    access: { default: access },
    handlers: { names: { greet: handler } },
    maxBodyBytes: 64,
    operations,
    ...options,
  });
}

/** Calls `names.greet` once. `events` holds what the observer saw, `calls` what was logged. */
async function call({ body = { name: "a" }, contentType = "application/json", user = null, ...options } = {}) {
  const calls = [];
  const events = [];
  const req = {
    headers: new Headers({ "content-type": contentType }),
    payload: { config: {}, logger: { error: (fields, message) => calls.push({ fields, message }) } },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    user,
  };
  const post = postEndpoint(
    createEndpoints({ onSettled: (event) => void events.push(event), ...options }),
    "/operations/names/greet"
  );
  const response = await post.handler(req);

  // A rejected observer is handled after the response.
  await setImmediate();

  return { calls, events, req, response, text: await response.text() };
}

function throwing(error) {
  return () => {
    throw error;
  };
}

const boom = new Error("boom");
const revoked = Proxy.revocable({}, {});
revoked.revoke();
const loggedEvents = ({ calls }) => calls.map(({ fields }) => fields.event);

for (const [name, status, code, options, checkError] of [
  ["a success", 200, undefined, {}],
  ["a success without output", 204, undefined, { handler: () => undefined }],
  ["a call without a user", 401, "UNAUTHORIZED", { access: () => false }],
  ["a user without access", 403, "FORBIDDEN", { access: () => false, user: { id: 1 } }],
  ["a malformed body", 400, "BAD_REQUEST", { body: "{" }],
  ["a large body", 413, "PAYLOAD_TOO_LARGE", { body: { name: "a".repeat(64) } }],
  ["another media type", 415, "UNSUPPORTED_MEDIA_TYPE", { contentType: "text/plain" }],
  ["an invalid input", 422, "INPUT_VALIDATION_FAILED", { body: {} }],
  [
    "a declared error",
    409,
    "NAME_TAKEN",
    {
      handler: ({ errors }) => {
        throw errors.NAME_TAKEN();
      },
    },
  ],
  [
    "an access function that throws",
    500,
    "INTERNAL_SERVER_ERROR",
    { access: throwing(boom) },
    (error) => assert.equal(error, boom),
  ],
  [
    "a handler that throws",
    500,
    "INTERNAL_SERVER_ERROR",
    { handler: throwing(boom) },
    (error) => assert.equal(error, boom),
  ],
  [
    "a handler that throws undefined",
    500,
    "INTERNAL_SERVER_ERROR",
    { handler: throwing(undefined) },
    (error) => assert.ok(error instanceof Error),
  ],
  [
    "output that its schema refuses",
    500,
    "INTERNAL_SERVER_ERROR",
    { handler: () => ({ message: 1 }) },
    (error) => assert.ok(error instanceof z.ZodError),
  ],
  [
    "output that JSON cannot hold",
    500,
    "INTERNAL_SERVER_ERROR",
    { handler: () => 1n },
    (error) => assert.match(error.message, /BigInt/u),
  ],
]) {
  test(`the observer sees ${name} exactly once`, async () => {
    const { calls, events, req, response, text } = await call(options);

    assert.equal(response.status, status);
    assert.equal(events.length, 1);

    const [event] = events;

    assert.equal(event.status, status);
    assert.equal(event.req, req);
    assert.equal(event.operation.name, "names.greet");
    assert.equal(event.operation.path, "/operations/names/greet");
    assert.ok(Number.isFinite(event.durationMs) && event.durationMs >= 0);
    assert.equal(event.code, code);

    if (code === undefined) {
      assert.deepEqual(Object.keys(event).sort(), ["durationMs", "operation", "req", "status"]);

      return;
    }

    assert.equal(JSON.parse(text).code, code);

    if (checkError) {
      checkError(event.error);
      assert.equal(calls.length, 1);
      assert.equal(event.error, calls[0].fields.err);
    } else {
      assert.ok(event.error instanceof CMSOperationError);
      assert.equal(event.error.code, code);
      assert.equal(calls.length, 0);
    }
  });
}

test("the observer gets an undeclared operation error as the log does, without its data", async () => {
  const error = new CMSOperationError({
    code: "BAD_REQUEST",
    data: { secret: "data-of-the-upstream" },
    defined: false,
    message: "upstream detail",
    status: 400,
  });
  const { calls, events } = await call({ handler: throwing(error) });

  assert.equal(events[0].status, 500);
  assert.equal(events[0].code, "INTERNAL_SERVER_ERROR");
  assert.equal(events[0].error, calls[0].fields.err);
  assert.equal(events[0].error.cause, error);
  assert.equal(Object.hasOwn(events[0].error, "data"), false);
});

test("the duration covers access, handler and output", async () => {
  const { events } = await call({
    access: () => setTimeout(20, true),
    handler: () => setTimeout(20, { message: "ok" }),
  });

  // A timer may fire up to a millisecond early.
  assert.ok(events[0].durationMs >= 38, `${events[0].durationMs} ms`);
});

test("a preflight is not an operation", async () => {
  const events = [];
  const preflight = createEndpoints({ onSettled: (event) => void events.push(event) })
    .find(({ method }) => method === "options");
  const response = await preflight.handler({ headers: new Headers(), payload: { config: {} } });

  assert.equal(response.status, 204);
  assert.equal(events.length, 0);
});

for (const [name, onSettled] of [
  ["throws", throwing(boom)],
  ["rejects", () => Promise.reject(boom)],
]) {
  for (const logFailures of [true, false]) {
    test(`an observer that ${name} changes nothing and is logged once, logFailures: ${logFailures}`, async (t) => {
      const unhandled = [];
      const onUnhandled = (reason) => unhandled.push(reason);

      process.on("unhandledRejection", onUnhandled);
      t.after(() => process.off("unhandledRejection", onUnhandled));

      const { calls, response, text } = await call({ logFailures, onSettled });

      assert.equal(response.status, 200);
      assert.equal(text, "{\"message\":\"ok\"}");
      assert.deepEqual(calls, [
        {
          fields: {
            err: boom,
            event: "payload_operations.observer.failed",
            operation: "names.greet",
            outcome: "failure",
          },
          message: "Operation observer failed",
        },
      ]);
      assert.deepEqual(unhandled, []);
    });
  }
}

test("an observer that throws a value that cannot be read changes nothing", async (t) => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);

  process.on("unhandledRejection", onUnhandled);
  t.after(() => process.off("unhandledRejection", onUnhandled));

  const result = await call({ onSettled: throwing(revoked.proxy) });

  assert.equal(result.response.status, 200);
  assert.deepEqual(loggedEvents(result), ["payload_operations.observer.failed"]);
  assert.equal(unhandled.length, 0);
});

test("an operation error that the observer throws is logged without its data", async () => {
  const error = new CMSOperationError({
    code: "NAME_TAKEN",
    data: { secret: "a" },
    defined: true,
    message: "Name is taken",
    status: 409,
  });
  const { calls } = await call({ onSettled: throwing(error) });

  assert.equal(calls.length, 1);
  assert.equal(Object.hasOwn(calls[0].fields.err, "data"), false);
  assert.equal(calls[0].fields.err.cause, error);
});

test("a failed operation and a failed observer are two log entries", async () => {
  const result = await call({ handler: throwing(new Error("handler down")), onSettled: throwing(boom) });

  assert.equal(result.response.status, 500);
  assert.deepEqual(loggedEvents(result), ["payload_operations.operation.failed", "payload_operations.observer.failed"]);
});

test("a slow observer does not delay the response", { timeout: 5000 }, async () => {
  const { response } = await call({ onSettled: () => new Promise(() => {}) });

  assert.equal(response.status, 200);
});

test("logFailures: false leaves the failure to the observer", async () => {
  const { calls, events, response } = await call({ handler: throwing(boom), logFailures: false });

  assert.equal(response.status, 500);
  assert.equal(calls.length, 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].error, boom);
});

test("an observer alone keeps the failure log", async () => {
  const result = await call({ handler: throwing(boom) });

  assert.equal(result.events.length, 1);
  assert.deepEqual(loggedEvents(result), ["payload_operations.operation.failed"]);
});

test("logFailures: false without onSettled is refused", () => {
  assert.throws(() => createEndpoints({ logFailures: false }), new TypeError("logFailures: false requires onSettled."));
});

test("an observer that is not a function is refused", () => {
  assert.throws(() => createEndpoints({ onSettled: {} }), new TypeError("onSettled must be a function."));
});
