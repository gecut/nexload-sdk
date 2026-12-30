import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { getEventListeners, once } from "node:events";
import { createServer } from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { createOperationsClient, defineClientPlugin } from "../../dist/client/index.js";
import { createCMSClient } from "../../dist/cms/index.js";
import { defineCMSOperations, operation } from "../../dist/contract/index.js";
import { isCMSOperationError } from "../../dist/errors/index.js";
import { isTimeoutError, timeoutPlugin } from "../../dist/plugins/timeout/index.js";

const packageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const readOperations = defineCMSOperations({
  files: {
    read: operation({ input: z.void(), output: z.object({ id: z.string() }) }),
    remove: operation({ input: z.void(), output: z.void() }),
    upload: operation({ input: z.void(), output: z.object({ id: z.string() }) }),
  },
});

function createClient({ fetch, plugins, timeout }) {
  return createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch,
    operations: readOperations,
    plugins: plugins ?? [timeoutPlugin({ timeout })],
  });
}

const answer = () => Response.json({ id: "a" });

/** Rejects with the reason of the signal, as `fetch` does, and never answers. */
const neverAnswers = (_url, { signal }) => new Promise((_resolve, reject) => {
  if (signal.aborted) {
    reject(signal.reason);
  } else {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }
});

/** The timers with this duration that neither fired nor were cleared. */
function trackTimers(t, duration) {
  const open = new Set();
  const { clearTimeout: realClear, setTimeout: realSet } = globalThis;

  globalThis.setTimeout = (callback, delay, ...args) => {
    const timer = realSet((...values) => {
      open.delete(timer);
      callback(...values);
    }, delay, ...args);

    if (delay === duration) {
      open.add(timer);
    }

    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    open.delete(timer);
    realClear(timer);
  };
  t.after(() => {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  });

  return open;
}

/** Sends the headers and the first bytes of a JSON body, and leaves the rest out. */
async function serveUnfinishedBody(t, status = 200) {
  const server = createServer((_request, response) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.write('{"id":');
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });

  return `http://127.0.0.1:${server.address().port}/api`;
}

function runChild(code, args = []) {
  const startedAt = Date.now();
  const child = spawnSync(process.execPath, [...args, "--input-type=module", "-e", code], {
    cwd: packageDirectory,
    encoding: "utf8",
    timeout: 60_000,
  });

  assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`);

  return { elapsed: Date.now() - startedAt, stdout: child.stdout };
}

test("timeoutPlugin({ timeout }) aborts a slow stub fetch; the rejection satisfies isTimeoutError(e) === true", async () => {
  const operations = defineCMSOperations({
    slowOp: operation({
      input: z.void(),
      output: z.boolean(),
    }),
  });

  let fetchAborted = false;
  const stubFetch = async (_url, init) => {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response("ok")), 1000);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        fetchAborted = true;
        reject(init.signal.reason);
      });
    });
  };

  const timeout = 50;
  const client = createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: stubFetch,
    operations,
    plugins: [timeoutPlugin({ timeout })],
  });

  const startTime = Date.now();
  await assert.rejects(
    async () => client.slowOp(),
    (error) => {
      assert.equal(isTimeoutError(error), true, "isTimeoutError(error) should be true");
      assert.equal(error.name, "CMSClientTimeoutError");
      assert.equal(error.code, "TIMEOUT");
      assert.equal(error.status, 408);
      assert.equal(error.defined, false);
      assert.ok(error.message.includes(`${timeout}ms`), `error message should include timeout duration: ${error.message}`);
      return true;
    }
  );

  const elapsed = Date.now() - startTime;
  assert.ok(elapsed < 900, `elapsed time (${elapsed}ms) should be well before stub finishes (< 900ms)`);
  assert.equal(fetchAborted, true, "fetch should have received abort event on signal");
});

test("timeoutPlugin validates timeout options", () => {
  for (const invalid of [0, -1, 1.5, "50", null, undefined, NaN, Infinity]) {
    assert.throws(
      () => timeoutPlugin({ timeout: invalid }),
      {
        message: "Timeout must be a positive finite integer.",
        name: "TypeError",
      }
    );
  }
});

test("fast fetch completes without timeout", async () => {
  const operations = defineCMSOperations({
    fastOp: operation({
      input: z.object({ value: z.string() }),
      output: z.object({ echoed: z.string() }),
    }),
  });

  const stubFetch = async () => new Response(
    JSON.stringify({ echoed: "hello" }),
    {
      headers: { "Content-Type": "application/json" },
      status: 200,
    }
  );

  const client = createOperationsClient({
    baseURL: "https://cms.example.com/api",
    fetch: stubFetch,
    operations,
    plugins: [timeoutPlugin({ timeout: 500 })],
  });

  const result = await client.fastOp({ value: "hello" });
  assert.deepEqual(result, { echoed: "hello" });
});

const finishedCalls = [
  ["a success", { fetch: async () => answer() }],
  ["an empty answer", { call: (client, options) => client.files.remove(undefined, options), fetch: async () => new Response(null, { status: 204 }) }],
  ["a failure answer", { code: "BAD_GATEWAY", fetch: async () => new Response("<html>", { status: 502 }) }],
  ["a rejected transport", { fetch: async () => { throw new TypeError("fetch failed"); }, message: "fetch failed" }],
  ["an output that does not fit", { code: "INTERNAL_SERVER_ERROR", fetch: async () => Response.json({ id: 1 }) }],
  ["a caller abort", { abort: true, fetch: neverAnswers, message: "stop" }],
  ["an expired deadline", { code: "TIMEOUT", fetch: neverAnswers, timeout: 20 }],
];

for (const [name, { abort = false, call = (client, options) => client.files.read(undefined, options), code, fetch, message, timeout = 60_000 }] of finishedCalls) {
  test(`a finished call leaves no timer and no listener: ${name}`, async (t) => {
    const timers = trackTimers(t, timeout);
    const controller = new AbortController();
    const client = createClient({ fetch, timeout });
    const calls = Promise.allSettled(Array.from({ length: 100 }, () => call(client, { signal: controller.signal })));

    if (abort) {
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(timers.size, 100);
      controller.abort(new Error("stop"));
    }

    for (const { reason, status } of await calls) {
      assert.equal(status, code === undefined && message === undefined ? "fulfilled" : "rejected");
      assert.equal(reason?.code, code);

      if (message !== undefined) {
        assert.equal(reason.message, message);
      }
    }

    assert.equal(timers.size, 0);
    assert.equal(getEventListeners(controller.signal, "abort").length, 0);
  });
}

test("a long-lived signal does not grow the heap", () => {
  const { stdout } = runChild(`
    import { z } from "zod";
    import { createOperationsClient } from "./dist/client/index.js";
    import { defineCMSOperations, operation } from "./dist/contract/index.js";
    import { timeoutPlugin } from "./dist/plugins/timeout/index.js";

    const { signal } = new AbortController();
    const client = createOperationsClient({
      baseURL: "https://cms.example.com/api",
      fetch: async () => new Response(null, { status: 204 }),
      operations: defineCMSOperations({ ping: operation({ input: z.void(), output: z.void() }) }),
      plugins: [timeoutPlugin({ timeout: 20 })],
    });
    const heapAfter = async (calls) => {
      for (let index = 0; index < calls; index += 1) {
        await client.ping(undefined, { signal });
      }

      for (let round = 0; round < 5; round += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        gc();
      }

      return process.memoryUsage().heapUsed;
    };
    const before = await heapAfter(5_000);

    console.log(await heapAfter(20_000) - before);
  `, ["--expose-gc"]);

  assert.ok(Number(stdout) < 1_000_000, `the heap grew by ${stdout.trim()} bytes`);
});

test("a caller abort passes through unchanged before the headers", async () => {
  const controller = new AbortController();
  const reason = new Error("stop");
  const call = createClient({ fetch: neverAnswers, timeout: 60_000 }).files.read(undefined, { signal: controller.signal });

  setTimeout(() => controller.abort(reason), 10);
  await assert.rejects(call, (error) => {
    assert.equal(error, reason);
    assert.equal(isTimeoutError(error), false);
    return true;
  });
});

test("a caller abort passes through unchanged while the body loads", async (t) => {
  const baseURL = await serveUnfinishedBody(t);
  const controller = new AbortController();
  const reason = new Error("stop");
  const client = createOperationsClient({
    baseURL,
    fetch: async (url, init) => {
      const response = await fetch(url, init);

      setTimeout(() => controller.abort(reason), 10);

      return response;
    },
    operations: readOperations,
    plugins: [timeoutPlugin({ timeout: 60_000 })],
  });

  await assert.rejects(client.files.read(undefined, { signal: controller.signal }), (error) => {
    assert.equal(error, reason);
    assert.equal(isTimeoutError(error), false);
    return true;
  });
});

test("a signal that is already aborted ends the call at once", async (t) => {
  const timers = trackTimers(t, 60_000);
  const reason = new Error("stop");
  const signal = AbortSignal.abort(reason);

  await assert.rejects(
    createClient({ timeout: 60_000 }).files.read(undefined, { signal }),
    (error) => error === reason
  );
  assert.equal(timers.size, 0);
  assert.equal(getEventListeners(signal, "abort").length, 0);
});

for (const status of [200, 500]) {
  test(`a deadline during the body is a timeout: HTTP status ${status}`, async (t) => {
    const client = createOperationsClient({
      baseURL: await serveUnfinishedBody(t, status),
      operations: readOperations,
      plugins: [timeoutPlugin({ timeout: 150 })],
    });

    await assert.rejects(client.files.read(), (error) => {
      assert.equal(isTimeoutError(error), true);
      assert.equal(error.code, "TIMEOUT");
      assert.equal(error.status, 408);
      return true;
    });
  });
}

test("a native SDK call keeps the native TimeoutError", async () => {
  const cms = createCMSClient({
    operations: readOperations,
    payload: { baseURL: "https://cms.example.com/api", fetch: neverAnswers },
    plugins: [timeoutPlugin({ timeout: 20 })],
  });

  await assert.rejects(cms.payload.find({ collection: "posts" }), (error) => {
    assert.equal(error.name, "TimeoutError");
    assert.ok(error instanceof DOMException);
    assert.equal(isCMSOperationError(error), false);
    assert.equal(isTimeoutError(error), true);
    return true;
  });
});

test("the deadline of a native SDK call covers its body", async (t) => {
  const cms = createCMSClient({
    operations: readOperations,
    payload: { baseURL: await serveUnfinishedBody(t) },
    plugins: [timeoutPlugin({ timeout: 150 })],
  });

  await assert.rejects(cms.payload.find({ collection: "posts" }), { name: "TimeoutError" });
});

test("a finished native SDK call does not keep the process alive", () => {
  const { elapsed } = runChild(`
    import { z } from "zod";
    import { createCMSClient } from "./dist/cms/index.js";
    import { defineCMSOperations, operation } from "./dist/contract/index.js";
    import { timeoutPlugin } from "./dist/plugins/timeout/index.js";

    const cms = createCMSClient({
      operations: defineCMSOperations({ ping: operation({ input: z.void(), output: z.void() }) }),
      payload: { baseURL: "https://cms.example.com/api", fetch: async () => Response.json({ docs: [] }) },
      plugins: [timeoutPlugin({ timeout: 30_000 })],
    });

    await cms.payload.find({ collection: "posts" });
  `);

  assert.ok(elapsed < 25_000, `the process ran for ${elapsed}ms`);
});

test("the timeout can depend on the operation", async () => {
  const slowFetch = (_url, { signal }) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(answer()), 200);

    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  });
  const client = createClient({
    fetch: slowFetch,
    timeout: (request) => request.operation?.name === "files.upload" ? 10_000 : 20,
  });

  assert.deepEqual(await client.files.upload(), { id: "a" });
  await assert.rejects(client.files.read(), { code: "TIMEOUT", message: "The request timed out after 20ms." });
});

test("a timeout that a timer cannot hold is refused", () => {
  assert.throws(() => timeoutPlugin({ timeout: 2 ** 31 }), {
    message: "Timeout must not exceed 2147483647ms.",
    name: "TypeError",
  });
  assert.equal(timeoutPlugin({ timeout: 2 ** 31 - 1 }).name, "timeout");
});

for (const [value, message] of [
  [0, "Timeout must be a positive finite integer."],
  [Number.NaN, "Timeout must be a positive finite integer."],
  [undefined, "Timeout must be a positive finite integer."],
  [2 ** 31, "Timeout must not exceed 2147483647ms."],
]) {
  test(`a timeout function that returns ${value} fails the call and nothing is sent`, async () => {
    let sent = 0;
    const client = createClient({
      fetch: async () => {
        sent += 1;
        return answer();
      },
      timeout: () => value,
    });

    await assert.rejects(client.files.read(), { message, name: "TypeError" });
    assert.equal(sent, 0);
  });
}

test("a plugin learns the end of an operation call, its body included", async () => {
  const events = [];
  const body = new ReadableStream({
    pull(controller) {
      events.push("body");
      controller.enqueue(new TextEncoder().encode('{"id":"a"}'));
      controller.close();
    },
  }, { highWaterMark: 0 });
  let request;
  const client = createClient({
    fetch: async () => new Response(body),
    plugins: [defineClientPlugin({
      name: "watch",
      wrapTransport: (next) => async (current) => {
        request = current;
        current.onSettled(() => events.push("settled"));

        const response = await next({ ...current });

        events.push("headers");

        return response;
      },
    })],
  });

  await client.files.read();
  assert.deepEqual(events, ["headers", "body", "settled"]);

  request.onSettled(() => events.push("late"));
  assert.deepEqual(events, ["headers", "body", "settled", "late"], "a callback that comes late runs at once");
});

const brokenPlugin = defineClientPlugin({
  name: "broken",
  wrapTransport: (next) => (request) => {
    request.onSettled(() => {
      throw new Error("broken callback");
    });

    return next(request);
  },
});

test("a callback that throws does not hold back the others", async (t) => {
  const timers = trackTimers(t, 60_000);
  const client = createClient({
    fetch: async () => answer(),
    plugins: [brokenPlugin, timeoutPlugin({ timeout: 60_000 })],
  });

  await assert.rejects(client.files.read(), { message: "broken callback" });
  assert.equal(timers.size, 0);
});

test("a callback that throws does not hide the error of the call", async (t) => {
  const timers = trackTimers(t, 60_000);
  const client = createClient({
    fetch: async () => new Response("down", { status: 503 }),
    plugins: [brokenPlugin, timeoutPlugin({ timeout: 60_000 })],
  });

  await assert.rejects(client.files.read(), { code: "SERVICE_UNAVAILABLE", status: 503 });
  assert.equal(timers.size, 0);
});

test("a native SDK request has no onSettled", async () => {
  let request;
  const cms = createCMSClient({
    operations: readOperations,
    payload: { baseURL: "https://cms.example.com/api", fetch: async () => Response.json({ docs: [] }) },
    plugins: [defineClientPlugin({
      name: "watch",
      wrapTransport: (next) => (current) => {
        request = current;
        return next(current);
      },
    })],
  });

  await cms.payload.find({ collection: "posts" });
  assert.equal(request.source, "payload");
  assert.equal(request.onSettled, undefined);
});
