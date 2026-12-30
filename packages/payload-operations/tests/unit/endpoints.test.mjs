import assert from "node:assert/strict";
import test from "node:test";

import { z } from "zod";

import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { createPayloadEndpoints, DEFAULT_MAX_BODY_BYTES } from "../../dist/server/index.js";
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

/** A JSON body of exactly `bytes` bytes. */
const bodyOfSize = (bytes) => "{}".padEnd(bytes);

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

test("unknown, missing and wrong leaves are refused", () => {
  const operations = defineCMSOperations({ group: { inner: define() }, x: define() });
  const handler = async () => undefined;
  const handlers = { group: { inner: handler }, x: handler };
  const refuse = (options, message) => assert.throws(
    () => createPayloadEndpoints({ access: { default: () => true }, handlers, operations, ...options }),
    { message, name: "TypeError" }
  );
  const access = (overrides) => ({ access: { default: () => true, overrides } });
  const limit = (overrides) => ({ maxBodyBytes: { overrides } });

  refuse({ handlers: { ...handlers, y: handler } }, "Unknown handler leaf: y");
  refuse({ handlers: { ...handlers, group: { inner: handler, y: handler } } }, "Unknown handler leaf: group.y");
  refuse({ handlers: { group: handlers.group } }, "Missing handler leaf: x");
  refuse({ handlers: { ...handlers, group: {} } }, "Missing handler leaf: group.inner");
  refuse({ handlers: { ...handlers, x: "handler" } }, "Invalid handler leaf: x");
  refuse({ handlers: undefined }, "handler tree must be an object.");

  refuse(access({ y: () => true }), "Unknown access override leaf: y");
  refuse(access({ group: () => true }), "Unknown access override leaf: group");
  refuse(access({ x: true }), "Invalid access override leaf: x");
  refuse(access({ x: {} }), "Invalid access override leaf: x");
  refuse(access(null), "access override tree must be an object.");

  refuse(limit({ y: 10 }), "Unknown maxBodyBytes override leaf: y");
  refuse(limit({ group: 10 }), "Unknown maxBodyBytes override leaf: group");
  refuse(limit({ x: "10" }), "Invalid maxBodyBytes override leaf: x");
  refuse(limit({ x: () => 10 }), "Invalid maxBodyBytes override leaf: x");
  refuse(limit({ x: {} }), "Invalid maxBodyBytes override leaf: x");
  refuse(limit(null), "maxBodyBytes override tree must be an object.");

  // The dotted name of an operation is not a key of a tree.
  refuse({ handlers: { "group.inner": handler, x: handler } }, "Unknown handler leaf: group.inner");
  refuse(access({ "group.inner": () => false }), "Unknown access override leaf: group.inner");
  refuse(limit({ "group.inner": 10 }), "Unknown maxBodyBytes override leaf: group.inner");
});

test("an inherited leaf is refused, because only own keys count", () => {
  const operations = defineCMSOperations({ group: { inner: define() }, x: define() });
  const refuse = (options, name) => assert.throws(
    () => createEndpoints(operations, options),
    { message: `Inherited leaf: ${name}. Set it on the tree itself.`, name: "TypeError" }
  );
  const access = (overrides) => ({ access: { default: () => true, overrides } });
  const deny = () => false;

  class Rules {
    x () {
      return false;
    }
  }

  refuse(access(Object.create({ x: deny })), "x");
  refuse(access(Object.create({ group: { inner: deny } })), "group.inner");
  refuse(access({ group: Object.create({ inner: deny }) }), "group.inner");
  refuse(access(new Rules()), "x");
  refuse({ maxBodyBytes: { overrides: Object.create({ x: 10 }) } }, "x");

  // Own keys on a tree with another prototype are fine.
  createEndpoints(operations, access(Object.assign(Object.create(null), { x: deny })));
});

test("the handlers set the CORS headers of Payload's config themselves", async () => {
  const [preflight] = createEndpoints(defineCMSOperations({ greet: define() }));
  const origin = "https://app.example.com";
  const allowedOrigin = async (handler, options) => {
    const req = createRequest(options);
    req.headers.set("Origin", origin);
    req.payload.config.cors = [origin];

    return (await handler(req)).headers.get("access-control-allow-origin");
  };
  const { handler } = postEndpoint(createEndpoints(defineCMSOperations({ greet: define() })), "/operations/greet");

  assert.equal(await allowedOrigin(preflight.handler), origin);
  assert.equal(await allowedOrigin(handler), origin);
  assert.equal(await allowedOrigin(handler, { body: "{" }), origin);
});

test("maxBodyBytes takes a default and overrides", async () => {
  const operations = defineCMSOperations({ files: { upload: define() }, greet: define() });
  const status = async (endpoints, path, bytes) => (
    await call(endpoints, `/operations/${path}`, { body: bodyOfSize(bytes) })
  ).status;

  const both = createEndpoints(operations, { maxBodyBytes: { default: 10, overrides: { files: { upload: 100 } } } });
  assert.equal(await status(both, "greet", 10), 200);
  assert.equal(await status(both, "greet", 50), 413);
  assert.equal(await status(both, "files/upload", 50), 200);
  assert.equal(await status(both, "files/upload", 101), 413);

  const onlyDefault = createEndpoints(operations, { maxBodyBytes: { default: 10 } });
  assert.equal(await status(onlyDefault, "files/upload", 11), 413);

  const onlyOverrides = createEndpoints(operations, { maxBodyBytes: { overrides: { files: { upload: 100 } } } });
  assert.equal(await status(onlyOverrides, "files/upload", 101), 413);
  assert.equal(await status(onlyOverrides, "greet", DEFAULT_MAX_BODY_BYTES), 200);
  assert.equal(await status(onlyOverrides, "greet", DEFAULT_MAX_BODY_BYTES + 1), 413);

  const plain = createEndpoints(operations, { maxBodyBytes: 20 });
  assert.equal(await status(plain, "files/upload", 20), 200);
  assert.equal(await status(plain, "files/upload", 21), 413);
});

test("an operation named like an Object.prototype member uses the default body limit", async () => {
  const endpoints = createEndpoints(defineCMSOperations({ other: define(), valueOf: define() }), {
    maxBodyBytes: { default: 10, overrides: { other: 100 } },
  });

  assert.equal((await call(endpoints, "/operations/valueOf", { body: bodyOfSize(11) })).status, 413);
});

test("a body limit that is not a positive integer is refused", () => {
  const operations = defineCMSOperations({ files: { upload: define() }, upload: define() });
  const refuse = (maxBodyBytes, message) => assert.throws(
    () => createEndpoints(operations, { maxBodyBytes }),
    { message, name: "TypeError" }
  );

  for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    refuse(value, "maxBodyBytes must be a positive integer.");
    refuse({ default: value }, "maxBodyBytes must be a positive integer.");
    refuse({ overrides: { upload: value } }, "maxBodyBytes must be a positive integer: upload");
    refuse({ overrides: { files: { upload: value } } }, "maxBodyBytes must be a positive integer: files.upload");
  }

  for (const value of [null, "10", [], () => 10, { default: "10" }]) {
    refuse(value, "maxBodyBytes must be a positive integer.");
  }
});
