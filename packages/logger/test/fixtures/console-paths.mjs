/*
 * Logs values with paths of the caller that go into them and find nothing, with the browser build and the real console
 * of the runtime. Pino clones each value into which a path goes, and no console can print the clone of a web object.
 * The test reads the output. Node, Bun and an Edge runtime can run it: `bun test/fixtures/console-paths.mjs`.
 */
import { configureLogger, logger } from "../../dist/index.browser.js";

const headers = () => new Headers({ host: "kept" });
const request = () => new Request("http://a.example/kept", { headers: headers() });
const form = new FormData();

form.append("name", "kept");

class Hidden {
  #note = "kept";

  get note() {
    return this.#note;
  }

  // Node, and the Edge runtime.
  [Symbol.for("nodejs.util.inspect.custom")]() {
    return this.#note;
  }

  [Symbol.for("edge-runtime.inspect.custom")]() {
    return this.#note;
  }
}

/** Values whose content must reach the console. */
const readable = {
  headers: headers(),
  request: request(),
  response: new Response("text", { headers: headers() }),
  form,
  query: new URLSearchParams("page=kept"),
  map: new Map([["id", "kept"]]),
  set: new Set(["kept"]),
  url: new URL("http://a.example/kept"),
  date: new Date("2020-02-02T02:02:02.000Z"),
};
/** Values of which only the line must stay. */
const opaque = {
  blob: new Blob(["text"]),
  signal: new AbortController().signal,
  stream: new ReadableStream(),
  exception: new DOMException("text"),
  buffer: new ArrayBuffer(1),
  view: new DataView(new ArrayBuffer(1)),
  bytes: new Uint8Array(1),
  pattern: /text/,
  weak: new WeakMap(),
  promise: Promise.resolve(),
  error: new TypeError("text"),
  hidden: new Hidden(),
};

function logAll(path, wrap) {
  configureLogger({ service: "edge", level: "info", force: true, redact: { paths: [path] } });
  for (const [name, value] of Object.entries(readable)) logger.info(wrap(value), `kept: ${path}: ${name}`);
  for (const [name, value] of Object.entries(opaque)) logger.info(wrap(value), `line: ${path}: ${name}`);
}

for (const path of ["value.x-key", "value.headers.x-key", "*.iban", "*.headers.iban", "*.*.iban", "*.*"]) {
  logAll(path, (value) => ({ value }));
}
for (const path of ["ctx.value.x-key", "ctx.value.headers.x-key", "*.*.iban", "ctx.*.iban", "*.value.iban"]) {
  logAll(path, (value) => ({ ctx: { value } }));
}
for (const path of ["list[*].x-key", "list[0].headers.x-key"]) logAll(path, (value) => ({ list: [value] }));
