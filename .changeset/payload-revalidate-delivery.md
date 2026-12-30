---
"@nexload-sdk/payload-revalidate": major
---

No committed change is lost while the web app restarts, and a slow web app never holds up a save.

| | Before | After |
| --- | --- | --- |
| Requests | One for each transaction, many at a time | One at a time for each revalidator. Changes that arrive meanwhile are merged |
| `collection` and `id` in a log entry | Of the document | Only when they are equal for all changes in the request |
| Hooks when the web app is down | Gave up after three attempts, in less than 1 s when the connection was refused | Keep trying for 60 s. `retryForMs: 0` gives the old end |
| Pause between attempts | Doubled without a limit | At most 5 s, plus up to 100 ms |
| `flush()` | `Promise<void>` | `flush({ timeoutMs }): Promise<boolean>`. `false` means that something was not delivered |
| Batch with `afterCommitPlugin()` | One for each request object | One for each transaction |
| Two copies of the package in one transaction | One could replace the batch of the other | Each sends its own |
| `timeoutMs` above 2147483647 | Accepted, and the requests failed | `TypeError` |
| `url` that is not `http` or `https`, or has a username or password | Accepted. Each request failed on Node.js, and the log entry had the whole URL | `TypeError` at creation, without the value |
| Own fake of `Revalidator` | `hooks`, `globalHooks`, `send`, `flush` | Also needs `enqueue`, and `flush` gives a boolean. Or use `createTestRevalidator()` |

**Raw SQL.** The new method `enqueue(req, targets)` adds targets to the batch of the transaction. Use it in place of a request from an after-commit callback:

```ts
runAfterCommit(req, `stock:${id}`, () => revalidator.send({ tags })); // before: the commit waits for the request
revalidator.enqueue(req, { tags }); // after
```

**Scripts and shutdown.** A script that never calls `flush()` stays alive for up to about 60 s when the web app is down. After a `flush({ timeoutMs })` that gave up it can end. Check the result:

```ts
await revalidator.flush(); // before
const isDelivered = await revalidator.flush({ timeoutMs: 20_000 }); // after
```

`flushAfterCommit()` of `payload-hooks` does not wait for these requests.

**Update together with `payload-hooks`, `payload-preset` and `payment`.** All of them must use the same major of `payload-hooks`.

At most 50,000 targets wait. Above that the oldest are dropped, with the warning `revalidate.batch.dropped` and `reason: "queue_full"`. The same event has `reason: "transaction_open"` when a transaction without the plugin stays open for more than 5 s. `send()` works as before: at once, with `retries` alone.

The trace ID of a change survives the merge. A request carries the first one, and its log entries list up to 10 in `traceIds`. A trace ID that cannot be a header value no longer makes the request fail.
