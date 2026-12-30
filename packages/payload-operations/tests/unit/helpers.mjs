import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// The copy that Payload's router uses, not one of our own.
const { match } = createRequire(fileURLToPath(import.meta.resolve("payload")))("path-to-regexp");

/**
 * Finds the POST endpoint of `path` as Payload's router does. Its `handler` sets `req.routeParams` first.
 * `undefined` when no endpoint matches.
 */
export function postEndpoint(endpoints, path) {
  for (const endpoint of endpoints) {
    const matched = endpoint.method === "post" && match(endpoint.path, { decode: decodeURIComponent })(path);

    if (matched) {
      return {
        handler: (req) => {
          req.routeParams = matched.params;

          return endpoint.handler(req);
        },
      };
    }
  }

  return undefined;
}
