/* eslint-disable turbo/no-undeclared-env-vars -- A variable for runs by hand. */
/*
 * Cost of a log line in nanoseconds, best of three rounds. Run by hand after a build, on both runtimes:
 *   node bench/log-line.mjs
 *   bun bench/log-line.mjs
 * `DIST=<path to another dist>/` measures another build.
 */
process.env.NODE_ENV = "production";

const dist = process.env.DIST ? new URL(process.env.DIST, "file://") : new URL("../dist/", import.meta.url);
const { configureLogger, getPayloadLoggerConfig, logger, withLogContext } = await import(new URL("index.js", dist));

const destination = { write() {} };
const configure = (redact) => configureLogger({ service: "bench", level: "info", destination, redact, force: true });

function measure(name, call, rounds = 40_000) {
  let best = Infinity;

  for (let index = 0; index < 8000; index++) call(index);
  for (let round = 0; round < 3; round++) {
    const start = process.hrtime.bigint();

    for (let index = 0; index < rounds; index++) call(index);
    best = Math.min(best, Number(process.hrtime.bigint() - start) / rounds);
  }
  console.log(name.padEnd(40), best.toFixed(0).padStart(7), "ns");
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

const child = logger.child({ component: "x" });
measure("disabled trace, long-lived child", () => child.trace(fields, "m"), 500_000);
measure("new child, then a disabled trace", (index) => logger.child({ traceId: `t${index}` }).trace(fields, "m"));
measure("new child, then info", (index) => logger.child({ traceId: `t${index}` }).info(fields, "m"));
measure("getPayloadLoggerConfig()", () => getPayloadLoggerConfig());

configure({ paths: ["customer.nationalCode", "*.iban"] });
measure("9 flat fields, custom paths", () => logger.info(fields, "m"));
