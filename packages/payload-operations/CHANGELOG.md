# @nexload-sdk/payload-operations

## 3.0.0

### Major Changes

- 0c0011f: Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

  Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

  | Range                                | Before                                                                         | After                                             |
  | ------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------- |
  | `payload`, `@payloadcms/*`           | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0`                                 |
  | `react`, `react-dom`                 | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`                                            | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
  | `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17`                                                                 | `>=16.4.5 <17.0.0`                                |
  | `zod`                                | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0`                    | `>=4.6.0 <5.0.0`                                  |
  | Node.js                              | `>=20.9.0`, or not stated                                                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           |

  Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

  **`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

  **`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

  **`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

  **`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

  ```ts
  import { DayPicker } from "react-day-picker/persian"; // before
  import { DayPicker } from "@daypicker/persian"; // after
  ```

  **Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

  ```ts
  // before
  await payload.update({
    collection,
    id,
    data: { price: { fa: 7, en: 8 } },
    locale: "all",
  });
  // after
  await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
  await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
  ```

  **`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

  **`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

  The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 7663633: Choose the timeout per operation, end the timer and the listener of a call with the call, and keep a password or a token out of the errors.

  | Before                                                            | After                                                                                                           |
  | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
  | a plugin that wraps two `timeoutPlugin`s                          | `timeoutPlugin({ timeout: (request) => … })`                                                                    |
  | `timeout: 2 ** 31` accepted, fired after 1 ms on Node.js          | refused; the limit is `2_147_483_647`                                                                           |
  | a `baseURL` with a username or password, or one that is not a URL | `TypeError` when the client is created. Before, each call failed on Node.js, and its error quoted the whole URL |

  ```ts
  timeoutPlugin({
    timeout: ({ operation }) =>
      operation?.name === "reports.export" ? 60_000 : 5_000,
  });
  ```

  `operation` is missing for a native Payload SDK call.

  The timer of an operation keeps a Node.js process alive until the call ends or times out. Before, a script could end first.

  New for plugins: `request.onSettled(callback)` of an operation request runs once when the call has ended, its body included. An error of the callback fails only a call that succeeded. `defineClientPlugin` no longer freezes the plugin, so a plugin can keep state on itself.

  Fixed:

  - A long-lived `AbortSignal` that is passed to many calls no longer collects listeners and memory.
  - An abort while the body loads rejects with the caller's reason, not with `INTERNAL_SERVER_ERROR`.
  - `baseInit.headers` as a `Headers` instance or a list of entries reaches native SDK calls. Before, they were dropped.
  - A header of a native SDK call replaces the base header of the same name in any letter case. Before, both values were joined.
  - A header with a value that is not valid, such as a token with a line break, fails the call with a `TypeError` that names the header. Before, the error quoted the value.
  - `createPayloadFetchAdapter` sends a `Request` with a body, and keeps its `cache`, `redirect`, `keepalive`, `integrity`, `mode` and referrer.

- 7663633: Run the schemas of an operation synchronously, and accept contracts of a second installed copy.

  |                                                          | Before                               | After                                                                        |
  | -------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------- |
  | Refinements, transforms and codecs that return a promise | just work                            | `operation({ async: true, … })`; otherwise the call fails with a `TypeError` |
  | `{ getUser, getuser }` in one tree                       | accepted, the second one unreachable | refused by `defineCMSOperations`                                             |
  | A contract built with 2.x                                |                                      | refused; update this package, `payment` and `sms` of an application together |

  **Asynchronous schemas.** On Node.js, a synchronous run of an object schema takes about a quarter to a half of the time. Look for schemas with an asynchronous refinement, transform or codec in the input, the output and the error data before you deploy:

  ```ts
  operation({ input: asyncInput, output }); // before
  operation({ async: true, input: asyncInput, output }); // after
  ```

  Without `async: true` the error on the client, or the failure log on the server, says `Operation "coupons.redeem" has an asynchronous schema. Set async: true in operation().` If the promise of such a schema rejects, Node.js also reports an unhandled rejection, which ends a process that has no handler for it.

  **Two copies.** From 3.0 on, two installed copies of the package recognise each other's contracts and errors. Before, a contract of another copy was refused as an invalid leaf.

  **Types.** An operation without `errors` has no error factories in its handler. Inside a tree the types allowed `errors.ANYTHING()` there, which failed at runtime.

  The new type `CMSOperationPromise` is the return type of a call. A package that emits declarations can export a function that returns one without an annotation.

- 7663633: Tell the caller what happened, and keep undeclared errors on the server.

  |                                                                                                                  | Before                                       | After                                                                |
  | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------- |
  | A handler or access function throws an undeclared `BAD_REQUEST`, `PAYLOAD_TOO_LARGE` or `UNSUPPORTED_MEDIA_TYPE` | reached the caller with its message and data | logged 500; declare the error in the contract and throw `errors.X()` |
  | An answer that is not an error of the package, such as a proxy page or an unknown route                          | `INTERNAL_SERVER_ERROR` 500                  | its real status and the code of that status, with `defined: false`   |
  | `safe()` around `redirect()` or `notFound()` of Next.js, or a stopped prerender                                  | returned a tuple                             | rejects with that error                                              |

  **Check `defined` before you read a code as a business answer.** A wrong `baseURL` now gives `NOT_FOUND`, and a proxy can give `UNAUTHORIZED`:

  ```ts
  if (error.code === "NOT_FOUND") {
  } // before
  if (isDefinedError(error, "NOT_FOUND")) {
  } // after
  ```

  A bare 408 counts as a timeout for `isTimeoutError`. A bare 422 is `BAD_REQUEST` with status 422, because `INPUT_VALIDATION_FAILED` promises that the handler did not run.

  The JSON on the wire is unchanged, so API and CMS can be deployed in any order.

  New: `toResult(call)` for a `"use cache"` function. It returns `{ ok: true, data }` or, for a declared error, `{ ok: false, error: { code, data, message, status } }` as plain data. It throws every other error, so a cache never stores a timeout or an outage:

  ```ts
  async function getProduct(slug: string) {
    "use cache";

    return toResult(cms.operations.catalog.getProduct({ slug }));
  }
  ```

  Fixed:

  - A declared error whose message differs between the two sides is still that error. The client shows the message of its own contract.
  - Output or error data that JSON cannot hold, such as a `bigint`, answers with a logged 500 of the package.
  - The failure log says why a declared error was refused, and no longer holds the `data` of an operation error.

- 7663633: Register one `POST` and one `OPTIONS` endpoint per operation set, limit bodies per operation, and observe every call.

  | Before                                                                                | After                                                                                   |
  | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
  | `endpoints.find((e) => e.path === "/operations/orders/create")`                       | two endpoints with a path pattern; in tests call `handleEndpoints` from `payload`       |
  | two endpoint sets for one large body                                                  | `maxBodyBytes: { overrides: { returns: { create: 21_000_000 } } }`; two sets still work |
  | `application/jsonp` and other media types that start with `application/json` accepted | only `application/json`, parameters allowed                                             |
  | `access.overrides` that inherits a rule from a prototype or a class                   | refused at start, like a key with a dot; set each rule on the tree itself               |
  | a hand-written wrapper around the handler tree for logs                               | `onSettled`, with `logFailures: false` when it logs failures itself                     |

  ```ts
  // before
  const endpoint = endpoints.find(
    (e) => e.path === "/operations/orders/create",
  );
  await endpoint.handler(req);
  // after
  await handleEndpoints({ config, request });
  ```

  Payload compiles the path of each endpoint until one matches. In a set of 91 operations, that took from 3 µs for the first to 176 µs for the last one. Now it takes 30 to 50 µs for each.

  `onSettled` runs once for each call, refused ones included, with `operation`, `req`, `durationMs`, `status`, `code` and `error`. The response does not wait for it. The failure log stays on beside it unless `logFailures: false`.

  Fixed:

  - An operation named like a member of `Object.prototype`, such as `valueOf`, now uses `access.default` when it has no override of its own.
  - A request body that breaks off answers 400 and is not logged as a failure of the server.
  - An access function that reads the body fails with a message that says so. Check the input in the handler, or read `req.clone()`, which buffers the body without `maxBodyBytes`.

  The examples showed `basePath: "/api/operations"` on the server, which always answered 404. Payload removes its API route first: use `basePath: "/operations"` and `baseURL: "https://cms.example.com/api"`.

## 2.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.

## 2.0.1

### Patch Changes

- ba5bf93: Operations that end in a `500 INTERNAL_SERVER_ERROR` response (throwing handler, throwing access function, or output that fails its schema) are now logged through `req.payload.logger` with event `payload_operations.operation.failed`. The response is unchanged.

## 2.0.0

### Major Changes

- 0f84db8: ### Breaking Changes
  - `createCMSClient` moved to `@nexload-sdk/payload-operations/cms` (removed from root and `./client`).
  - `timeoutPlugin` moved to `@nexload-sdk/payload-operations/plugins/timeout` (no longer exported from root).
  - `createOperationsClient` is public in `@nexload-sdk/payload-operations/client` for standalone RPC without `@payloadcms/sdk`.
  - Client sends caller's original input (`z.input`) over the wire; transforms and defaults execute once on the server.
  - `access.default` is required in `createPayloadEndpoints` (missing default throws `TypeError` at config time).
  - Handler return type is `z.output<output>` and is encoded via `z.encodeAsync` (unrecognized keys are dropped).
  - Output and defined error-data schemas must be codec-safe (unidirectional `.transform()` is not supported; use `z.codec`).
  - Zod peer dependency floor raised to `>=4.1.0 <5.0.0`.
  - `@payloadcms/sdk` is now an optional peer dependency (only required when using `./cms`).
  - Request bodies over 1 MiB (`maxBodyBytes`, default `1_048_576`) are rejected with HTTP 413 `PAYLOAD_TOO_LARGE`.

  ### New
  - Standalone RPC client via `createOperationsClient` from `@nexload-sdk/payload-operations/client` with zero `@payloadcms/sdk` dependency.
  - Symmetrical codec wire model with `z.encodeAsync` / `z.decodeAsync` dropping unmodeled keys.
  - Bidirectional `Date` support using `z.codec`.
  - Built-in `maxBodyBytes` request body size limiting (default 1 MiB) with HTTP 413 responses.
  - Enforced access control requiring `access.default` at configuration time.

  For detailed migration instructions and examples, see the [Migrating to 2.0](https://gecut.github.io/nexload-sdk/packages/payload-operations/guides/) guide.

## 1.0.0

### Major Changes

- 783e1e4: publish

## 0.2.0

### Minor Changes

- abe627e: publish

## 0.1.0

Initial release.

- Define recursive Zod operation contracts with typed domain errors.
- Create Payload POST and CORS preflight endpoints with typed handlers and access policies.
- Create a client that combines native `PayloadSDK` access with matching operation methods.
- Compose client transport plugins and classify operation timeouts.
- Validate inputs, outputs, and error envelopes at asynchronous runtime boundaries.
