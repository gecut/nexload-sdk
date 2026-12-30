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

test("a set of 50 operations returns one post and one options endpoint", async () => {
  const names = Array.from({ length: 50 }, (_, index) => `op${index}`);
  const endpoints = createEndpoints(defineCMSOperations(Object.fromEntries(names.map((name) => [name, define()]))));
  const path = `/operations/:operation(${names.join("|")})`;

  assert.deepEqual(
    endpoints.map((endpoint) => [endpoint.method, endpoint.path]),
    [["options", path], ["post", path]]
  );

  for (const name of names) {
    assert.equal(await (await call(endpoints, `/operations/${name}`)).json(), name);
  }

  const preflight = await endpoints[0].handler(createRequest());
  assert.equal(preflight.status, 204);
});

test("each operation reaches its own handler, access rule and metadata", async () => {
  const operations = defineCMSOperations({
    "carts": { get: define(), getAll: define() },
    "get": define(),
    "send-code_2": define(),
    "users": { roles: { find: define() } },
  });
  const seen = [];
  const rule = (label) => ({ operation: metadata }) => {
    seen.push([label, metadata]);

    return true;
  };
  const endpoints = createEndpoints(operations, {
    access: {
      default: rule("default"),
      overrides: { carts: { getAll: rule("carts.getAll") }, users: { roles: { find: rule("users.roles.find") } } },
    },
    basePath: "/shop/v1",
  });

  assert.equal(endpoints[1].path, "/shop/v1/:operation(carts/get|carts/getAll|get|send-code_2|users/roles/find)");

  const cases = [
    ["carts/get", "carts.get", "default", operations.carts.get],
    ["carts/getAll", "carts.getAll", "carts.getAll", operations.carts.getAll],
    ["get", "get", "default", operations.get],
    ["send-code_2", "send-code_2", "default", operations["send-code_2"]],
    ["users/roles/find", "users.roles.find", "users.roles.find", operations.users.roles.find],
  ];

  for (const [path, name, label, definition] of cases) {
    const response = await call(endpoints, `/shop/v1/${path}`);

    assert.equal(response.status, 200, path);
    assert.equal(await response.json(), name);

    const [usedRule, metadata] = seen.pop();
    assert.equal(usedRule, label, path);
    assert.deepEqual(metadata, { definition, name, path: `/shop/v1/${path}` });
    assert.equal(Object.isFrozen(metadata), true);
    assert.equal(seen.length, 0, "one rule runs per call");
  }

  for (const path of ["carts", "carts/getA", "carts/getAll/x", "carts.get", "users/roles", "x/get", ""]) {
    assert.equal(postEndpoint(endpoints, `/shop/v1/${path}`), undefined, path);
  }
});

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

test("a handler called without a known route parameter answers 404", async () => {
  let ran = 0;
  const count = () => {
    ran += 1;

    return true;
  };
  const [, post] = createEndpoints(defineCMSOperations({ greet: define() }), {
    access: { default: count },
    handlers: { greet: async () => count() },
  });

  for (const routeParams of [undefined, {}, { operation: "other" }, { operation: "constructor" }, { operation: ["greet"] }]) {
    const response = await post.handler(createRequest({ routeParams }));
    const { message, ...envelope } = await response.json();

    assert.equal(response.status, 404);
    assert.deepEqual(envelope, { code: "NOT_FOUND", defined: false, status: 404 });
    assert.equal(typeof message, "string");
  }

  assert.equal(ran, 0);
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
