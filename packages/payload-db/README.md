# @nexload-sdk/payload-db

**Internal and unpublished (`"private": true`).** Atomic status transitions and lease claims on Payload's SQL adapters (`@payloadcms/db-postgres`, `@payloadcms/db-sqlite`).

`@nexload-sdk/payment` and `@nexload-sdk/sms` list this package under `devDependencies`. The repo bundler externalizes only `dependencies` and `peerDependencies`, so its code is bundled into each consumer's `dist`; consumers never install it.

Rule for consumers: no public `.d.ts` may reference `@nexload-sdk/payload-db`. Wrap a helper in your own typed function when you need to expose it.

## Exports

| Function | What it does |
| --- | --- |
| `claimField(req, collection, id, field, from, to)` | Sets `field` to `to` where it holds one of `from`. Returns whether a row changed. |
| `holdRow(req, collection, id, statuses)` | Holds a row in one of `statuses` until the request's transaction ends. Returns whether it holds the row. Throws a `TypeError` when there is no open transaction: none was started, it has ended, or the adapter runs without transactions. |
| `touchRow(req, collection, id, statuses)` | Bumps `updatedAt` on a row in one of `statuses`. Returns whether a row changed. Holds nothing. |
| `claimLease(req, collection, id, now, leaseCutoff)` | Claims a `queued` row, or a `claimed` row whose lease ran out. Returns whether this caller won it. |
| `claimLeases(req, collection, rows, now, leaseCutoff, { counter }?)` | Claims a batch of such rows and returns the ids that this caller won, in the order of `rows`. |
| `claimUnset(req, collection, id, field, value, statuses?)` | Sets `field` only while it is empty, so one caller wins. Returns whether a row changed. An empty string counts as set. |
| `endLease(req, collection, id, claimedAt, data)` | Ends a lease only if the caller still holds it, then applies `data`. Returns the updated document, or `null` when the lease is gone. |
| `transition(req, collection, id, from, data)` | Moves `status` from one of `from` to `data.status` and applies `data`. Returns the updated document, or `null` when the status had already moved. |
| `withTransaction(req, work)` | Runs `work` on the request's transaction, opening and committing one when there is none. Rejects when that transaction was rolled back before its commit, and with a `TransactionEndedError` when the request names one that has ended. |
| `TransactionEndedError` | The class of that error. |

Every helper runs on the request's transaction when there is one. Any other database adapter throws a `TypeError`.

`field` is a column key: the `status` of a group `delivery` is `delivery_status`. A field that the collection does not store as one column of its table (unknown, localized, `hasMany`, `array`, `blocks`, a relationship to several collections) throws a `TypeError`. Only `touchRow`, `holdRow`, `endLease` and `transition` change `updatedAt`.

### Which function needs a transaction

| Function | Without an open transaction on `req` |
| --- | --- |
| `holdRow` | Throws a `TypeError`: the write would release at once and hold nothing. |
| `claimField`, `claimUnset`, `touchRow`, `claimLease` | One statement, stored at once. |
| `claimLeases` | One statement for each counter value, each stored at once. |
| `endLease`, `transition` | Open their own. On an adapter without transactions, the status update and the update of `data` are stored one after the other. |
| `withTransaction` | Opens one. On an adapter without transactions, `work` just runs. |

To read a row and write it back safely, hold it first. This needs adapter transactions: on `@payloadcms/db-sqlite` set `transactionOptions: {}`, on `@payloadcms/db-postgres` do not set it to `false`.

```ts
await withTransaction(req, async () => {
  if (!(await holdRow(req, "jobs", id, ["queued"]))) return;

  const job = await req.payload.findByID({ collection: "jobs", id, req });

  await req.payload.update({ collection: "jobs", id, data: { total: job.total + 1 }, req });
});
```

To move `updatedAt` only, use `touchRow`.

### Claiming a batch

```ts
const won = new Set(await claimLeases(req, "jobs", rows, now, leaseCutoff, { counter: "claims" }));
const mine = rows.filter((row) => won.has(row.id));
```

- `rows` are the rows as Payload returned them, read with the counter field. Only `id` and that field are used. A row with its id in another spelling (`"05"` for 5) can be claimed and missing from the result.
- `counter` is optional: a top-level number field that each claim raises by one, in the same statement. Null and a missing value count as 0. A row whose counter has changed since it was read is not claimed.
- Rows with the same counter value take one statement, whatever their number. Without a transaction, a statement that fails after another one leaves the rows already claimed as they are, until their lease runs out.
- On Postgres, `claimLease` and `claimLeases` skip a row that another transaction holds, instead of waiting for it. The next pass finds the row again.

### How `withTransaction` ends

- The call that opened the transaction (the owner) commits it when `work` resolves and rolls it back when `work` throws. Calls of `withTransaction`, `transition` and `endLease` on the same request join it. The owner first waits for all that are running, so do not await the owner inside a joined call. The packages that bundle this one share this state, so a call of one package waits for the calls of another.
- Several calls in a row in a branch beside the owner are not one unit. When one has settled, the owner can end, and the next call then gets a transaction of its own. Wrap them in one `withTransaction` to store all or nothing.
- A joined call neither commits nor rolls back. What it wrote is stored only when the owner commits. It does not wait for the owner, so it can resolve although the owner rolls back afterwards.
- The request keeps the ID until the `COMMIT` or `ROLLBACK` has settled, after-commit callbacks included, as when Payload ends a transaction. A call that starts in that time waits and then opens its own. A plain Payload operation on the request does not wait: it runs outside any transaction, as it does beside a commit of Payload.
- An after-commit callback that calls it with the request of the commit gets a `TransactionEndedError` at once, whoever opened the transaction, because the commit waits for the callback. `work` does not run. Use a new request there.
- That check knows the callback by its async context (`AsyncLocalStorage`). A callback that was bound to another context, with `AsyncResource.bind` or `AsyncLocalStorage.snapshot()`, or one that awaits work in a queue that was started earlier, looks like a call from outside when this package opened the transaction. A call from outside waits for the commit, so with the request of the commit both wait for each other for ever. Only a new request avoids this. Refusing every call while the callbacks run is no way out: it would also refuse a branch beside the owner that only has to wait.
- When the transaction cannot begin, the call rejects and the request forgets the attempt, so a later call asks the database again.
- Payload rolls the transaction back when one of its operations fails, and Postgres when a statement fails. The owner then rejects, even if `work` caught the error. What `work` writes after such an error can be stored on its own, so let the error of a database call leave `work`.
- A transaction that Payload itself opened, for example around the hooks of an operation, does not wait for the calls that join it.

## Runtime constraints

Payload server only. Requires a SQL database adapter.

`@payloadcms/db-sqlite` runs without transactions unless it gets `transactionOptions: {}`, and `holdRow` refuses there.

## Tests

`test:integration` runs on SQLite. `test:postgres` runs the same files on the database of `PAYLOAD_DB_POSTGRES_URL`, in a schema of its own:

```bash
PAYLOAD_DB_POSTGRES_URL=postgres://… pnpm exec turbo run test:integration test:postgres --filter=@nexload-sdk/payload-db
```
