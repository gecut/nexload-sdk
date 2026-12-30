import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

import { z } from "zod";

import { createOperationsClient, defineClientPlugin } from "../../dist/client/index.js";
import { createCMSClient, createPayloadFetchAdapter } from "../../dist/cms/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";

const operations = defineCMSOperations({
  ping: operation({ input: z.object({ id: z.string() }).optional(), output: z.void() }),
});
const baseURL = "https://cms.example.com/api";
const noContent = async () => new Response(null, { status: 204 });

test("a plugin may keep state on itself", async () => {
  class CountingPlugin {
    count = 0;
    name = "counting";

    wrapTransport(next) {
      return (request) => {
        this.count++;

        return next(request);
      };
    }
  }

  const plugin = new CountingPlugin();

  assert.equal(defineClientPlugin(plugin), plugin);

  const client = createOperationsClient({ baseURL, fetch: noContent, operations, plugins: [plugin] });

  await client.ping();
  await client.ping();
  assert.equal(plugin.count, 2);
});

test("duplicate and malformed plugins are refused", () => {
  const wrapTransport = (next) => next;
  const create = (plugins) => createOperationsClient({ baseURL, fetch: noContent, operations, plugins });

  assert.throws(() => create([{ name: "a", wrapTransport }, { name: "a", wrapTransport }]), {
    message: "Duplicate CMS client plugin: a",
    name: "TypeError",
  });

  for (const malformed of [null, undefined, "a", {}, { name: "a" }, { name: " ", wrapTransport }, { name: 1, wrapTransport }]) {
    const expected = { message: "Invalid CMS client plugin.", name: "TypeError" };

    assert.throws(() => create([malformed]), expected);
    assert.throws(() => defineClientPlugin(malformed), expected);
  }
});

test("headers and fetch options reach the transport", async () => {
  let sent;
  const client = createOperationsClient({
    baseInit: { cache: "no-store", headers: { "Content-Length": "1", "X-Base": "base", "X-Both": "base" } },
    baseURL,
    fetch: async (_url, init) => {
      sent = init;

      return new Response(null, { status: 204 });
    },
    operations,
  });

  await client.ping({ id: "a" }, {
    cache: "force-cache",
    headers: new Headers({ "Content-Type": "text/plain", "x-both": "call" }),
    next: { tags: ["ping"] },
  });

  assert.deepEqual(Object.fromEntries(sent.headers), {
    "content-type": "application/json",
    "x-base": "base",
    "x-both": "call",
  });
  assert.equal(sent.cache, "force-cache");
  assert.deepEqual(sent.next, { tags: ["ping"] });
  assert.equal(sent.method, "POST");
  assert.equal(sent.body, '{"id":"a"}');
});

/** Calls `find` of the native SDK and resolves to the init that the transport got. */
async function findInit(baseInit, callInit) {
  let sent;
  const cms = createCMSClient({
    operations,
    payload: {
      baseInit,
      baseURL,
      fetch: async (_url, init) => {
        sent = init;

        return Response.json({ docs: [] });
      },
    },
  });

  await cms.payload.find({ collection: "posts" }, callInit);

  return sent;
}

const headerForms = [
  ["Headers", (entries) => new Headers(entries)],
  ["an entry list", (entries) => entries],
  ["a plain object", (entries) => Object.fromEntries(entries)],
];

for (const [name, form] of headerForms) {
  test(`native SDK calls send baseInit.headers in every form: ${name}`, async () => {
    const sent = await findInit({ cache: "no-store", headers: form([["Authorization", "base"]]) });

    assert.equal(new Headers(sent.headers).get("authorization"), "base");
    assert.equal(sent.cache, "no-store");
  });

  test(`a header of a native SDK call replaces the base header: ${name}`, async () => {
    const sent = await findInit(
      { headers: form([["Authorization", "base"], ["X-Base", "base"]]) },
      { headers: form([["authorization", "call"]]) }
    );

    assert.equal(new Headers(sent.headers).get("authorization"), "call");
    assert.equal(new Headers(sent.headers).get("x-base"), "base");
  });
}

test("native SDK calls work without base headers", async () => {
  assert.deepEqual([...(await findInit(undefined)).headers], []);
});

test("a base header that changes later reaches both kinds of calls", async () => {
  const seen = [];
  const headers = { Authorization: "first" };
  const cms = createCMSClient({
    operations,
    payload: {
      baseInit: { headers },
      baseURL,
      fetch: async (url, init) => {
        seen.push(new Headers(init.headers).get("authorization"));

        return url.includes("/operations/") ? new Response(null, { status: 204 }) : Response.json({ docs: [] });
      },
    },
  });

  headers.Authorization = "second";
  await cms.operations.ping();
  await cms.payload.find({ collection: "posts" });
  assert.deepEqual(seen, ["second", "second"]);
});

test("the fetch adapter sends a Request with a body through real fetch", async (t) => {
  const received = [];
  const server = createServer(async (request, response) => {
    const chunks = [];

    for await (const chunk of request) {
      chunks.push(chunk);
    }

    received.push({
      body: Buffer.concat(chunks).toString("utf8"),
      header: request.headers["x-custom"],
      method: request.method,
      url: request.url,
    });
    response.end("ok");
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });

  const send = createPayloadFetchAdapter(({ init, url }) => fetch(url, init));

  // `fetch` refuses `keepalive` for a stream, and the body of a Request is one.
  for (const [body, keepalive] of [["x".repeat(200_000), false], ["small", true]]) {
    const response = await send(new Request(`http://127.0.0.1:${server.address().port}/api/posts`, {
      body,
      headers: { "X-Custom": "a" },
      keepalive,
      method: "PUT",
    }));

    assert.equal(await response.text(), "ok");
    assert.deepEqual(received.pop(), { body, header: "a", method: "PUT", url: "/api/posts" });
  }
});

test("the fetch adapter keeps the fields of a Request", async () => {
  const fields = {
    cache: "no-store",
    credentials: "include",
    integrity: "sha256-YQ==",
    keepalive: true,
    mode: "same-origin",
    redirect: "manual",
    referrer: "",
    referrerPolicy: "no-referrer",
  };
  let sent;
  const send = createPayloadFetchAdapter(async ({ init }) => {
    sent = init;

    return new Response("ok");
  });

  await send(new Request("https://cms.example.com/api/posts", fields));

  for (const [name, value] of Object.entries(fields)) {
    assert.equal(sent[name], value, name);
  }

  assert.equal("duplex" in sent, false);
});

test("the fetch adapter leaves out a mode that fetch refuses", async () => {
  let sent;
  const send = createPayloadFetchAdapter(async ({ init }) => {
    sent = init;

    return new Response("ok");
  });
  const request = new Request("https://cms.example.com/api/posts");

  Object.defineProperty(request, "mode", { value: "navigate" });
  await send(request);
  assert.equal("mode" in sent, false);
  assert.ok(new Request("https://cms.example.com/api/posts", sent));
});

const clients = {
  createCMSClient: (url, options) => createCMSClient({ operations, payload: { ...options, baseURL: url } }).operations,
  createOperationsClient: (url, options) => createOperationsClient({ ...options, baseURL: url, operations }),
};

for (const [name, create] of Object.entries(clients)) {
  test(`${name} refuses a base URL that fetch refuses and quotes, without its password`, () => {
    for (const url of [
      "https://user:PASSWORD@cms.example.com/api",
      "https://PASSWORD@cms.example.com/api",
      "https://:PASSWORD@cms.example.com/api",
      "//user:PASSWORD@cms.example.com/api",
      "https://user:PASS/WORD@cms.example.com/api",
    ]) {
      assert.throws(
        () => create(url, { fetch: noContent }),
        (error) => {
          assert.ok(error instanceof TypeError);
          assert.equal(error.message, "Payload baseURL must be a valid URL without a username and password.");
          assert.equal(error.cause, undefined);

          return true;
        },
        url
      );
    }

    // A browser resolves a path against its page.
    for (const url of [baseURL, "http://localhost:3000", "/api", "/api/@tenant", "api"]) {
      assert.doesNotThrow(() => create(url, { fetch: noContent }), url);
    }
  });
}

const secret = "PASSWORD\nend";
const invalidHeaders = [
  ["a plain object", { Accept: "*/*", "X-Token": secret }],
  ["an entry list", [["Accept", "*/*"], ["X-Token", secret]]],
];

/** Fails unless `error` names the header, and neither it nor a cause has the value. */
function namesHeaderOnly(error) {
  assert.ok(error instanceof TypeError);
  assert.equal(error.message, "The value of the request header \"X-Token\" is not valid.");
  assert.equal(error.cause, undefined);
  assert.doesNotMatch(error.stack, /PASSWORD/);

  return true;
}

for (const [form, headers] of invalidHeaders) {
  test(`a header value that is not valid fails the call without the value: ${form}`, async () => {
    for (const create of Object.values(clients)) {
      await assert.rejects(create(baseURL, { baseInit: { headers }, fetch: noContent }).ping(), namesHeaderOnly);
      await assert.rejects(create(baseURL, { fetch: noContent }).ping(undefined, { headers }), namesHeaderOnly);
    }

    await assert.rejects(async () => findInit({ headers }), namesHeaderOnly);
    await assert.rejects(async () => findInit({}, { headers }), namesHeaderOnly);
  });
}

test("other headers that are not valid fail the call without their text", async () => {
  const cases = [
    // The two sides are swapped, so the name has the secret.
    [[[secret, "X-Token"]], "A request header has a name that is not valid."],
    // A character that no header can hold.
    [{ "X-Token": "PASSWORD\u200b" }, "The value of the request header \"X-Token\" is not valid."],
    [[["X-Token", "PASSWORD", "more"]], "The request headers are not valid."],
    ["PASSWORD", "The request headers are not valid."],
  ];

  for (const [headers, message] of cases) {
    const client = createOperationsClient({ baseInit: { headers }, baseURL, fetch: noContent, operations });

    await assert.rejects(client.ping(), (error) => {
      assert.equal(error.name, "TypeError");
      assert.equal(error.message, message);
      assert.equal(error.cause, undefined);

      return true;
    });
  }
});
