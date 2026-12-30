/* eslint-disable turbo/no-undeclared-env-vars -- A variable for runs by hand. */
/*
 * Cost of a log line in nanoseconds, best of three rounds. Run by hand after a build, on both runtimes:
 *   node bench/log-line.mjs
 *   bun bench/log-line.mjs
 * `DIST=<path to another dist>/` measures another build.
 */
import { createServer, request } from "node:http";

process.env.NODE_ENV = "production";

const dist = process.env.DIST ? new URL(process.env.DIST, "file://") : new URL("../dist/", import.meta.url);
const { configureLogger, getPayloadLoggerConfig, logger, withLogContext } = await import(new URL("index.js", dist));

const destination = { write() {} };
const configure = (redact) => configureLogger({ service: "bench", level: "info", destination, redact, force: true });

function measure(name, call, rounds = 40_000) {
  let best = Infinity;

  for (let index = 0; index < Math.min(rounds, 8000); index++) call(index);
  for (let round = 0; round < 3; round++) {
    const start = process.hrtime.bigint();

    for (let index = 0; index < rounds; index++) call(index);
    best = Math.min(best, Number(process.hrtime.bigint() - start) / rounds);
  }
  console.log(name.padEnd(48), best.toFixed(0).padStart(7), "ns");
}

const fields = {
  event: "cms.request.completed", operation: "catalog.list", durationMs: 12, status: 200, traceId: "abcd1234",
  component: "cms", service: "web", outcome: "success", origin: "http://a.example",
};
const sensitive = { event: "a.b.c", phone: "0912", user: { id: 1, token: "t" } };
const customer = new class Customer {
  id = 1;
  phone = "0912";

  toJSON() {
    return { id: this.id, contact: this.phone };
  }
}();
const createList = (create) => ({ event: "a.b.c", customers: Array.from({ length: 20 }, (_, id) => create({ id, phone: "0912" })) });
/** The shape of a model of an ORM. */
class Model {
  constructor(values) {
    this.values = values;
  }

  get phone() {
    return this.values.phone;
  }

  toJSON() {
    return { ...this.values };
  }
}
const plainList = createList((values) => values);
const modelList = createList((values) => new Model(values));
/** Holds much more than it logs, like a request that knows its application. */
const largeRequest = new class Request {
  id = 1;
  context = Object.fromEntries(Array.from({ length: 20_000 }, (_, index) => [`key${index}`, { index }]));
  raw = { headers: { authorization: "a", host: "h" } };

  get headers() {
    return this.raw.headers;
  }

  toJSON() {
    return { id: this.id };
  }
}();
const err = new Error("outer", { cause: new Error("inner") });

configure();
measure("message only", () => logger.info("m"));
measure("9 flat fields", () => logger.info(fields, "m"));
measure("sensitive fields, two levels", () => logger.info(sensitive, "m"));
measure("a class with toJSON", () => logger.info({ event: "a.b.c", customer }, "m"));
measure("err with a cause", () => logger.error({ err, event: "a.b.c" }, "m"));
withLogContext({ traceId: "t", requestId: "r" }, () => {
  measure("9 flat fields in a context", () => logger.info(fields, "m"));
});

/** Runs a call with a request as a Node server gets it. */
async function withRawRequest(call) {
  const server = createServer((req, res) => {
    call(req);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  await new Promise((resolve, reject) => {
    const { port } = server.address();

    request({ port, headers: { authorization: "a", cookie: "c" } }, (res) => res.resume().on("end", resolve)).on("error", reject).end();
  });
  server.close();
}

/** The cases whose cost must not depend on what the value could lead to. */
async function measureRequests(suffix) {
  measure(`a class with a large context${suffix}`, () => logger.info({ req: largeRequest }, "m"), 2000);
  await withRawRequest((req) => {
    measure(`a raw Node request${suffix}`, () => logger.info({ req }, "m"), 1000);
  });
}

await measureRequests("");

const child = logger.child({ component: "x" });
measure("disabled trace, long-lived child", () => child.trace(fields, "m"), 500_000);
measure("new child, then a disabled trace", (index) => logger.child({ traceId: `t${index}` }).trace(fields, "m"));
measure("new child, then info", (index) => logger.child({ traceId: `t${index}` }).info(fields, "m"));
measure("getPayloadLoggerConfig()", () => getPayloadLoggerConfig());

configure({ paths: ["customer.nationalCode", "*.iban"] });
measure("9 flat fields, custom paths", () => logger.info(fields, "m"));
measure("a class with toJSON, custom paths", () => logger.info({ event: "a.b.c", customer }, "m"));
await measureRequests(", other paths");
configure({ paths: ["customers[*].phone"] });
measure("9 flat fields, a named path", () => logger.info(fields, "m"));
measure("a list of 20 objects, path into it", () => logger.info(plainList, "m"), 4000);
measure("a list of 20 models with toJSON, path into it", () => logger.info(modelList, "m"), 4000);
configure({ paths: ["req.headers.host"] });
await measureRequests(", used path");
