import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { createPayloadEndpoints } from "../../dist/server/index.js";
import { postEndpoint } from "./helpers.mjs";

const define = () => operation({ input: z.unknown(), output: z.unknown() });

function createRequest({ body = "{}", routeParams, user = null } = {}) {
  return {
    headers: new Headers({ "content-type": "application/json" }),
    payload: { config: {} },
    routeParams,
    text: async () => body,
    user,
  };
}

/** Endpoints for `operations`. Each handler answers with the name of its operation. */
function createEndpoints(operations, options = {}) {
  const handlersOf = (tree) => Object.fromEntries(Object.entries(tree).map(([key, value]) => [
    key,
    value.input ? async ({ operation: { name } }) => name : handlersOf(value),
  ]));

  return createPayloadEndpoints({
    access: { default: () => true },
    handlers: handlersOf(operations),
    operations,
    ...options,
  });
}

const call = (endpoints, path, request) => postEndpoint(endpoints, path).handler(createRequest(request));

test("letter case and a trailing slash reach the same operation", async () => {
  const endpoints = createEndpoints(defineCMSOperations({ carts: { getAll: define() } }), {
    access: { default: () => false, overrides: { carts: { getAll: ({ req }) => Boolean(req.user) } } },
  });

  for (const path of ["carts/getAll", "carts/getall", "CARTS/GETALL", "carts/getAll/"]) {
    const response = await call(endpoints, `/operations/${path}`, { user: { id: 1 } });
    assert.equal(response.status, 200, path);
    assert.equal(await response.json(), "carts.getAll");
    assert.equal((await call(endpoints, `/operations/${path}`)).status, 401, path);
  }
});

test("an operation named like an Object.prototype member uses access.default", async () => {
  for (const name of ["valueOf", "toString", "toLocaleString"]) {
    let called = false;
    const endpoints = createEndpoints(defineCMSOperations({ [name]: define(), other: define() }), {
      access: { default: () => false, overrides: { other: () => false } },
      handlers: {
        [name]: async () => {
          called = true;
        },
        other: async () => undefined,
      },
    });

    assert.equal((await call(endpoints, `/operations/${name}`)).status, 401, name);
    assert.equal(called, false, name);
  }
});
