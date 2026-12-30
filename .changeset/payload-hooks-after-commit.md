---
"@nexload-sdk/payload-hooks": major
"@nexload-sdk/payload-preset": major
---

After-commit callbacks run only for data that the database kept, in every process that starts Payload, and they no longer have to hold up the save.

| | Before | After |
| --- | --- | --- |
| Logger | `afterCommitPlugin({ logger: { error } })` | `logger` needs `error` and `warn` |
| Plugin listed twice | The `logger` of the last one was used | The `logger` of the first one is used |
| Installation | In `onInit`. In a script with `disableOnInit`, and in the `onInit` of an earlier plugin, `runAfterCommit` threw | When Payload creates its database adapter |
| Aborted Postgres transaction | Callbacks ran, although nothing was saved | Dropped, with the warning `payload-hooks.after_commit.transaction_aborted` |
| Bulk write in which a nested call fails | Callbacks ran for documents that were rolled back | Dropped; a later registration gives the warning `payload-hooks.after_commit.callback_dropped` |
| Registration with the ID of a transaction that has ended | Never ran | Runs on the next microtask |
| Versions 3 and 4 in one process | — | They do not share an installation |

**Update the packages together.** `payload-hooks`, `payload-revalidate`, `payload-preset` and `payment` must use the same major of `payload-hooks`. A copy of version 3 does not find the installation of version 4, so its `runAfterCommit` throws and its `isAfterCommitInstalled` returns `false`.

**Logger.** Add `warn` to your own logger:

```ts
afterCommitPlugin({ logger: { error: report } }); // before
afterCommitPlugin({ logger: { error: report, warn: report } }); // after
```

**Network requests in a callback.** The save waits for each callback, as before. Give a callback that sends a request the new option `background`:

```ts
runAfterCommit(req, `tags:${id}`, () => sender.send(tags)); // before: the save waits for the request
runAfterCommit(req, `tags:${id}`, () => sender.send(tags), { background: true }); // after
```

At most 100 callbacks run in the background for one Payload instance. Above that the commit waits, and nothing is dropped.

**Cost.** A Postgres transaction that writes a document or has callbacks sends one more statement, `select 1`, before its `COMMIT`. Postgres answers the `COMMIT` of an aborted transaction without an error, so only this check shows that nothing was saved.

New in `payload-hooks`:

- `flushAfterCommit(payload, { timeoutMs })` waits for running callbacks. Call it before `payload.destroy()` in scripts and shutdown handlers.
- `transactionValue(req, key, create)` keeps one object for as long as the transaction is open, so many documents can share one callback.
- `withTransaction(req, work)` saves several writes together or none of them. The call that opened the transaction rejects when the data was not saved. A call that joined it, for example beside it in a `Promise.allSettled`, can resolve for data that is rolled back later. In an after-commit callback with the request of the commit it rejects at once, so use a new request there.
- Keys can be symbols. Two copies of a library then never replace each other's callback.
- The warning `payload-hooks.after_commit.callback_unverified`, when a callback runs although the last write of its request was rolled back.

New in `payload-preset`: `afterCommit` also accepts the options of `afterCommitPlugin()`, and the type `AfterCommitPluginOptions` is exported.
