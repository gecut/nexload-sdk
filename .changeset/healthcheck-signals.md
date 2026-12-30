---
"@nexload-sdk/healthcheck": major
"@nexload-sdk/healthcheck-node": major
---

Listen to process signals only when the app asks for it.

Before, a manager with the Node adapter listened to `SIGTERM` and `SIGINT` on its own:

```ts
createHealthManager({
  service: { name: "api" },
  runtime: nodeRuntimeAdapter(),
  checks: [shutdownCheck()],
});
```

After, name the signals:

```ts
createHealthManager({
  service: { name: "api" },
  runtime: nodeRuntimeAdapter(),
  shutdownSignals: ["SIGTERM", "SIGINT"],
  checks: [shutdownCheck()],
});
```

Without the option, readiness stays `ok` during a shutdown unless the app calls `health.setShutdownState(true)`.

- The listener of the old version kept a process without another listener alive after `SIGTERM`. Now the signal ends such a process as usual. An app or library with its own listener owns the exit and the drain.
- The first arrival of a signal ends its tracking. `setShutdownState(false)` resets the state and does not start the tracking again.
- One handler per signal serves all managers of a process, so many managers or a hot reload do not add listeners.
- The option throws `HEALTHCHECK_INVALID_CONFIG` with a runtime that has no `onShutdown` (`"auto"`, `bunRuntimeAdapter()`), and for a name that the process cannot listen to.
- If you call `nodeRuntimeAdapter().onShutdown()` yourself, keep the function that it returns: the callback is dropped when nothing holds it.
