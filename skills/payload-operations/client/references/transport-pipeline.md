# Transport pipeline

## Client plugins

Define plugins through `defineClientPlugin({ name, wrapTransport })` from `@nexload-sdk/payload-operations/client`. Names are unique and composition is right-to-left, making the first configured plugin outermost. Always call `next` once unless the plugin intentionally terminates the request.

Every request carries:
- `source: "payload"` for native SDK calls;
- `source: "operation"` plus operation name/path for custom calls.

`next` resolves when the headers arrive. To release something at the end of the call, register it on an operation request:

```ts
request.onSettled?.(() => release());
```

The callback runs once after the body, for a success, a failure, a timeout and an abort. A callback that throws fails a call that succeeded; a failed call keeps its own error. Native SDK requests have no `onSettled`. Pass `{ ...request, init }` to `next`, so that the next plugin keeps it.

`defineClientPlugin` returns the object as it is, so a plugin may keep state on itself.

Base `RequestInit` is applied before call options. Call headers may override base headers, but operations always set POST, own the body, set JSON content type, and remove `Content-Length`.

## Timeout plugin

Import `timeoutPlugin` from `@nexload-sdk/payload-operations/plugins/timeout`:

```ts
import { timeoutPlugin } from "@nexload-sdk/payload-operations/plugins/timeout";

const plugin = timeoutPlugin({ timeout: 5000 }); // milliseconds
```

The options object takes `{ timeout }` (do not use `{ ms }`): a positive integer of at most `2_147_483_647`, or a function that returns one for each request:

```ts
timeoutPlugin({
  timeout: ({ operation }) => (operation?.name === "files.upload" ? 60_000 : 5_000),
});
```

`operation` is missing for native SDK calls. Do not wrap two timeout plugins in one.

`timeoutPlugin` combines an existing caller signal with a timer. The time covers the body, and the timer of an operation ends with the call. Only operation timeouts become the package timeout error (`isTimeoutError(error) === true`); caller aborts and native Payload SDK failures pass through unchanged. Custom plugins should preserve request metadata and signal.
