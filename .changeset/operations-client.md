---
"@nexload-sdk/payload-operations": major
---

Choose the timeout per operation, and end the timer and the listener of a call with the call.

| Before | After |
| --- | --- |
| a plugin that wraps two `timeoutPlugin`s | `timeoutPlugin({ timeout: (request) => … })` |
| `timeout: 2 ** 31` accepted, fired after 1 ms on Node.js | refused; the limit is `2_147_483_647` |

```ts
timeoutPlugin({
  timeout: ({ operation }) => (operation?.name === "reports.export" ? 60_000 : 5_000),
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
- `createPayloadFetchAdapter` sends a `Request` with a body, and keeps its `cache`, `redirect`, `keepalive`, `integrity`, `mode` and referrer.
