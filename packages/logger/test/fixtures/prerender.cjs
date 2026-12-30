// Runs log calls in the store of a Next.js prerender and prints which of them end the prerender.
// The arguments are the entries of two installed copies of the logger. It needs a process of its own,
// because Next.js replaces the clock and the random functions of the process.
const { AsyncLocalStorage } = require("node:async_hooks");
const crypto = require("node:crypto");

const { nextRequire, payloadPino } = require("../siblings.mjs");

// Next.js sets this global before it loads its stores.
globalThis.AsyncLocalStorage = AsyncLocalStorage;

const fromNext = nextRequire();

for (const name of ["date", "random", "web-crypto", "node-crypto"]) {
  fromNext(`next/dist/server/node-environment-extensions/${name}`);
}

const { workAsyncStorage } = fromNext("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = fromNext("next/dist/server/app-render/work-unit-async-storage.external");

const [entry, lateEntry] = process.argv.slice(2);
const sdk = require(entry);
const aborted = {};
const ids = [];
const lines = [];

function run(name, fn, type = "prerender") {
  const controller = new AbortController();
  const store = {
    type,
    controller,
    phase: "render",
    renderSignal: controller.signal,
    dynamicTracking: { dynamicAccesses: [], syncDynamicErrorWithStack: null },
  };

  workAsyncStorage.run({ route: "/" }, () => workUnitAsyncStorage.run(store, fn));
  aborted[name] = controller.signal.aborted;
}

run("control: Date.now()", () => Date.now());
run("control: randomUUID()", () => crypto.randomUUID());
run("control: Date.now(), client component", () => Date.now(), "prerender-client");

// This line goes to stdout, before the result.
run("warn, not configured", () => sdk.logger.warn({ event: "web.page.degraded" }, "not configured"));
run("resolveTraceId, not configured", () => ids.push(sdk.resolveTraceId({})));

const destination = { write: (line) => { lines.push(JSON.parse(line)); } };
const log = sdk.configureLogger({ service: "web", destination });
const config = sdk.getPayloadLoggerConfig();
const payloadLogger = payloadPino()(config.options, config.destination);
const failing = {
  get field() {
    throw new Error("getter");
  },
};

run("warn, configured", () => log.warn("m"));
run("warn, configured, client component", () => log.warn("m"), "prerender-client");
run("error with a cause, configured", () => log.error({ err: new Error("outer", { cause: new Error("inner") }) }));
run("child line with a context", () => {
  sdk.withLogContext({ traceId: "trace-1234" }, () => log.child({ module: "page" }).warn("context"));
});
run("a line of Payload's pino", () => payloadLogger.warn("m"));

// Its own paths also run on the base fields when the logger is made.
const user = { iban: "i", toJSON: () => ({ iban: "i" }) };

sdk.configureLogger({ service: "web", destination, redact: { paths: ["*.iban"] }, base: { user }, force: true });
run("a logger that Payload builds in the render", () => {
  payloadPino()(sdk.getPayloadLoggerConfig().options, destination).warn("own paths");
});
sdk.configureLogger({ service: "web", destination, force: true });

run("a failed line", () => log.warn(failing, "m"));
run("resolveTraceId without a header", () => ids.push(sdk.resolveTraceId({})));
run("resolveTraceId with a bad header", () => ids.push(sdk.resolveTraceId(new Headers({ "x-trace-id": "bad id!" }))));
run("a copy that loaded inside the render", () => {
  const late = require(lateEntry);

  late.logger.warn("late");
  ids.push(late.resolveTraceId({}));
});

process.stdout.write(`${JSON.stringify({ aborted, ids, lines })}\n`);
