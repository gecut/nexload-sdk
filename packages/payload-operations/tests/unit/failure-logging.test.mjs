import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { defineCMSOperations, operation } from "../../dist/contract/index.js";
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

const operations = defineCMSOperations({
  greet: operation({
    errors: { NAME_TAKEN: { message: "Name is taken", status: 409 } },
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
