# @nexload-sdk/plugin-kit

**Internal and unpublished (`"private": true`).** Runtime pieces shared by `@nexload-sdk/payment` and `@nexload-sdk/sms`.

Both packages list this package under `devDependencies`. The repo bundler externalizes only `dependencies` and `peerDependencies`, so its code is bundled into each consumer's `dist`; consumers never install it. Rule for consumers: no public `.d.ts` or built `.js` may reference `@nexload-sdk/plugin-kit` (each consumer's `internal-deps` test checks it).

Package-specific errors are injected as factories, so `PaymentError` and `SmsError` stay each package's own. Event names are passed in by the caller, so log events keep their package prefix.

## `@nexload-sdk/plugin-kit/api`

Runs on the API server. Imports no `payload` (a test checks the built file).

| Export | What it does |
| --- | --- |
| `createWorkerLoop({ intervalMs, pass, runPass?, slowAfterMs?, log, events, startedFields?, label })` | Scheduler of a queue worker: `{ start, tick, stop, status }`. Passes never overlap and the next one is set after the last ended. A pass or a logger that throws does not stop the schedule. A pass may return `{ more, outcome }`: after `more: true` the next pass follows at once, after `outcome: "failure"` or a throw it waits `intervalMs`. All `tick()` calls made during a pass share one following pass. `status()` tells the state, the start of the running pass and the last result. `stop({ timeoutMs?, signal? })` ends the schedule at once and waits for the running pass, without a limit when none is given. At the limit it aborts the `signal` that `pass(shouldStop, signal)` got, logs one warning (`events.stopTimedOut`) and resolves. The pass may then still run, and `status().state` stays `stopping` until it ends. Stop several loops with `Promise.all` so they share one grace time. A pass that awaits `stop()` of its own loop must give a limit. `slowAfterMs` logs one warning (`events.slow`) for a pass that runs longer. `stop()` before `start()` and `start()` after `stop()` do nothing. An `intervalMs` or `slowAfterMs` that is not above 0 and at most 2147483647 throws a `RangeError`; a `timeoutMs` that is `NaN` or negative makes `stop()` reject with one, after the schedule was stopped. |
| `withDeadline(ms, run, onTimeout, { signal }?)` | Runs `run(signal)` and rejects with `onTimeout(ms)` at the deadline, even if `run` ignores the signal. Its timer keeps the process alive and is cleared when `run` settles. An `ms` that is not above 0 and at most 2147483647 (so also `NaN` and `Infinity`) rejects with a `RangeError`, and `run` is not called. When the given `signal` aborts first, it rejects with the reason of that signal and aborts the one of `run`; if that happened before its turn, `run` is not called. |
| `isAbortLike(error)` | `TimeoutError` or `AbortError` by name. |
| `adapterErrorFields(error)` | The only parts of an adapter error that may be logged: name and a short upper-case `code`. |
| `createCmsCaller(toError, { timeoutMs, onTimeout }?)` | Returns a function that awaits a CMS operation and rethrows its error through `toError`. It takes a started promise or a function `(signal) => promise`. With the options, a call that has not settled after `timeoutMs` rejects with `onTimeout(timeoutMs)`, which does not go through `toError`. At that moment the `signal` aborts, so a function that passes it on ends the request; a started promise is only abandoned. The CMS may still have done the work. Without the options there is no deadline. A `timeoutMs` that is not above 0 and at most 2147483647 throws a `RangeError` when the caller is created. |
| `translateDefinedError(error, known, make, isOwn)` | Turns a defined CMS error with a known code into the package's own error. |
| `openCredentials({ opener, schema, sealed, fail })` | Opens and validates sealed credentials; seal and schema errors are dropped without a cause. |

### Log context of a pass

- A scheduled pass has a new `traceId` and nothing else in its log context. It does not see the context of the code that called `start()`.
- A pass from `tick()` runs in the context of its caller and keeps its `traceId`. It gets a new one when there is none. A shared pass uses the context of the first caller.
- `runPass(pass)` wraps every pass, for a host with a request context of its own. Await `pass()` once. The loop waits until both have ended. The pass counts as failed when the wrapper rejects, does not call `pass()` before it ends, or catches its error.
- The clean context is the one in which the module was loaded. Import it at startup, not first inside a request.

```ts
createWorkerLoop({
  // ...
  runPass: (pass) => requestContext.run({ traceId: getLogContext().traceId }, pass),
});
```

## `@nexload-sdk/plugin-kit/cms`

Payload side. Needs `payload` (types only).

| Export | What it does |
| --- | --- |
| `constantTimeEqual(a, b)`, `hasServiceToken(req, token)` | Bearer service-token check in constant time. |
| `adminAction(scope, options, run)` | Admin-only `POST /:id/<action>` endpoint: 403 for others, the package's own error becomes a 4xx with its code. |
| `json(status, body)`, `refusalStatus(code, statuses)` | Response helper (`no-store`) and status lookup (default 409). |
| `sameInstant(a, b)` | Two ISO strings name the same instant. |

## Runtime constraints

`./api`: any server runtime. Without `node:async_hooks` a scheduled pass keeps the context of its caller. `./cms`: Payload server only.
