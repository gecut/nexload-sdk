/*
 * Logs objects of the web platform with the browser build and the real console of the runtime. A console prints what
 * these objects hold, while JSON writes `{}`. The test reads the output. Node, Bun and an Edge runtime can run it:
 * `node test/fixtures/console-values.mjs`, `bun test/fixtures/console-values.mjs`.
 */
import { configureLogger, logger } from "../../dist/index.browser.js";

const SECRET = "s3cret";
const headers = () => new Headers({ authorization: `Bearer ${SECRET}`, cookie: `sid=${SECRET}`, host: "kept" });
const request = () => new Request("http://a.example/kept", { method: "POST", headers: headers(), body: "text" });
const form = new FormData();

form.append("password", SECRET);
form.append("name", "kept");

const values = {
  headers: { headers: headers() },
  "a request": { req: request() },
  "headers in a plain request": { req: { method: "GET", headers: headers() } },
  "a request under another key": { incoming: request() },
  "a response": { res: new Response("text", { headers: headers() }) },
  "headers under another key": { incoming: headers() },
  "a form": { form },
  "a query": { query: new URLSearchParams({ token: SECRET, page: "kept" }) },
  "a map": { user: new Map([["phone", SECRET], ["id", "kept"]]) },
};

configureLogger({ service: "edge", level: "info" });
for (const [name, fields] of Object.entries(values)) {
  logger.info(fields, `field: ${name}`);
  logger.child(fields).info(`binding: ${name}`);
}
// The console could also read what an object holds under symbols.
logger.info(request(), "record: a request");

configureLogger({
  service: "edge", level: "info", force: true,
  redact: { paths: ["headers.x-key", "*.headers.x-key", "users[*].iban", "query.*"], replaceDefaults: true },
});

const own = () => new Headers({ "x-key": SECRET, host: "kept" });

logger.info({ headers: own() }, "path: headers");
logger.info({ req: new Request("http://a.example/kept", { headers: own() }) }, "path: a request");
logger.info({ req: { method: "GET", headers: own() } }, "path: headers in a plain request");
logger.info({ users: [new Map([["iban", SECRET], ["id", "kept"]])] }, "path: a map in a list");
logger.info({ query: new URLSearchParams({ q: SECRET }), id: "kept" }, "path: a query");
