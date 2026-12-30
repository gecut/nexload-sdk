import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

import { z } from "zod";

import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { CMSOperationError } from "../../dist/errors/index.js";
import { createPayloadEndpoints } from "../../dist/server/index.js";
import { postEndpoint } from "./helpers.mjs";

function createFakeRequest({ body, logger, user = null } = {}) {
  const payload = { config: {} };

  if (logger !== undefined) {
    payload.logger = logger;
  }

  return {
    headers: new Headers({ "content-type": "application/json" }),
    payload,
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    user,
  };
}

// The codec fails on a value that it does not know, with that value in its message.
const unit = z.codec(z.string(), z.string(), {
  decode: (value) => value,
  encode: (value) => {
    if (value !== "piece") {
      throw new RangeError(`unknown unit ${value}`);
    }

    return value;
  },
});
const stockData = z.object({ available: z.int(), items: z.array(z.object({ id: z.string() })).optional(), unit: unit.optional() });

// The CommonJS build of Zod is a second copy, as a contract can bring it along.
const secondZod = createRequire(import.meta.url)("zod");

const operations = defineCMSOperations({
  greet: operation({
    errors: {
      NAME_TAKEN: { message: "Name is taken", status: 409 },
      OUT_OF_STOCK: { data: stockData, message: "Out of stock", status: 409 },
      TOO_LATE: { data: secondZod.object({ days: secondZod.int() }), message: "Too late", status: 409 },
    },
    input: z.object({ name: z.string() }),
    output: z.object({ message: z.string() }),
  }),
});

function setup(handler, access = () => true) {
  const calls = [];
  const logger = { error: (fields, message) => calls.push({ fields, message }) };
  const endpoints = createPayloadEndpoints({
    access: { default: access },
    handlers: { greet: handler },
    operations,
  });
  const post = postEndpoint(endpoints, "/operations/greet");

  return { calls, logger, post };
}

test("handler that throws is logged once with the original error", async () => {
  const { calls, logger, post } = setup(async () => {
    throw new Error("boom");
  });
  const response = await post.handler(createFakeRequest({ body: { name: "a" }, logger }));

  assert.equal(response.status, 500);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].message, "Operation failed");
  assert.equal(calls[0].fields.event, "payload_operations.operation.failed");
  assert.equal(calls[0].fields.operation, "greet");
  assert.equal(calls[0].fields.outcome, "failure");
  assert.equal(calls[0].fields.err.message, "boom");
});

test("output that fails its schema is logged", async () => {
  const { calls, logger, post } = setup(async () => ({ message: 1 }));
  const response = await post.handler(createFakeRequest({ body: { name: "a" }, logger }));

  assert.equal(response.status, 500);
  assert.equal(calls.length, 1);
});

test("access function that throws is logged", async () => {
  const { calls, logger, post } = setup(
    async () => ({ message: "ok" }),
    () => {
      throw new Error("access boom");
    }
  );
  const response = await post.handler(createFakeRequest({ body: { name: "a" }, logger }));

  assert.equal(response.status, 500);
  assert.equal(calls.length, 1);
});

test("input validation failure is not logged", async () => {
  const { calls, logger, post } = setup(async () => ({ message: "ok" }));
  const response = await post.handler(createFakeRequest({ body: {}, logger }));

  assert.equal(response.status, 422);
  assert.equal(calls.length, 0);
});

test("denied access is not logged", async () => {
  const { calls, logger, post } = setup(async () => ({ message: "ok" }), () => false);
  const response = await post.handler(createFakeRequest({ body: { name: "a" }, logger }));

  assert.equal(response.status, 401);
  assert.equal(calls.length, 0);
});

test("defined error is not logged", async () => {
  const { calls, logger, post } = setup(async ({ errors }) => {
    throw errors.NAME_TAKEN();
  });
  const response = await post.handler(createFakeRequest({ body: { name: "a" }, logger }));

  assert.equal(response.status, 409);
  assert.equal(calls.length, 0);
});

test("missing payload logger", async () => {
  const { post } = setup(async () => {
    throw new Error("boom");
  });
  const response = await post.handler(createFakeRequest({ body: { name: "a" } }));

  assert.equal(response.status, 500);
});

test("logger that throws does not change the response", async () => {
  const { post } = setup(async () => {
    throw new Error("boom");
  });
  const logger = {
    error: () => {
      throw new Error("logger down");
    },
  };
  const response = await post.handler(createFakeRequest({ body: { name: "a" }, logger }));

  assert.equal(response.status, 500);
});

for (const [name, options, message] of [
  [
    "data that does not fit its schema",
    { code: "OUT_OF_STOCK", data: { available: "3" }, message: "Out of stock" },
    /^Defined error "OUT_OF_STOCK" was refused: data is invalid at "available": Invalid input: expected number, received string$/u,
  ],
  [
    "two invalid fields",
    { code: "OUT_OF_STOCK", data: { available: "3", items: [{ id: 1 }] }, message: "Out of stock" },
    /^Defined error "OUT_OF_STOCK" was refused: data is invalid at "available": .+; at "items\.0\.id": .+$/u,
  ],
  [
    "data that does not fit the schema of a second Zod copy",
    { code: "TOO_LATE", data: { days: "3" }, message: "Too late" },
    /^Defined error "TOO_LATE" was refused: data is invalid at "days": .+$/u,
  ],
  [
    "missing data",
    { code: "OUT_OF_STOCK", message: "Out of stock" },
    /^Defined error "OUT_OF_STOCK" was refused: data is invalid: Invalid input: expected object, received undefined$/u,
  ],
  [
    "data that its codec cannot encode",
    { code: "OUT_OF_STOCK", data: { available: 3, unit: "crate" }, message: "Out of stock" },
    /^Defined error "OUT_OF_STOCK" was refused: its data schema threw RangeError$/u,
  ],
  [
    "data without a declared schema",
    { code: "NAME_TAKEN", data: { name: "a" } },
    /^Defined error "NAME_TAKEN" was refused: the contract declares no data for it$/u,
  ],
  [
    "another status",
    { code: "NAME_TAKEN", status: 400 },
    /^Defined error "NAME_TAKEN" was refused: its status is 400, the contract declares 409$/u,
  ],
  [
    "another message",
    { code: "NAME_TAKEN", message: "Someone has it" },
    /^Defined error "NAME_TAKEN" was refused: its message is not the one of the contract$/u,
  ],
  [
    "an undeclared code",
    { code: "SOLD_OUT" },
    /^Defined error "SOLD_OUT" was refused: the contract does not declare it$/u,
  ],
  [
    "a code that is a name of Object.prototype",
    { code: "toString" },
    /^Defined error "toString" was refused: the contract does not declare it$/u,
  ],
]) {
  test(`the log says why a defined error was refused: ${name}`, async () => {
    const error = new CMSOperationError({ defined: true, message: "Name is taken", status: 409, ...options });
    const { calls, logger, post } = setup(async () => {
      throw error;
    });
    const response = await post.handler(createFakeRequest({ body: { name: "a" }, logger }));

    assert.equal(response.status, 500);
    assert.equal((await response.json()).code, "INTERNAL_SERVER_ERROR");
    assert.equal(calls.length, 1);
    assert.match(calls[0].fields.err.message, message);
    assert.equal(calls[0].fields.err.cause, error);
  });
}
