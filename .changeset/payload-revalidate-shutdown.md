---
"@nexload-sdk/payload-revalidate": major
---

A process can end by itself after a `flush()` that gave up.

| | Before | After |
| --- | --- | --- |
| `flush({ timeoutMs })` gave `false` at its limit, and the web app is still down | The process stayed for up to about 60 s, longer than the usual grace time of a container | The process can end. What still waits is lost with it |
| The process goes on after that | It kept trying | The same, and the next change keeps the process alive again. A change whose transaction was still open at the limit does not |
| A script that never calls `flush()` | It stayed until all was delivered or given up | The same |

A shutdown no longer needs `process.exit()` because of this package:

```ts
// before
await revalidator.flush({ timeoutMs: 5_000 });
await payload.destroy();
process.exit(0);
```

```ts
// after
const isDelivered = await revalidator.flush({ timeoutMs: 5_000 }); // false: these pages keep their old content for now
await payload.destroy();
```

A script that must deliver every change gives `flush()` a longer limit.
