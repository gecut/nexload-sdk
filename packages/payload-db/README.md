# @nexload-sdk/payload-db

**Internal and unpublished (`"private": true`).** Atomic status transitions and lease claims on Payload's SQL adapters (`@payloadcms/db-postgres`, `@payloadcms/db-sqlite`).

`@nexload-sdk/payment` and `@nexload-sdk/sms` list this package under `devDependencies`. The repo bundler externalizes only `dependencies` and `peerDependencies`, so its code is bundled into each consumer's `dist`; consumers never install it.

Rule for consumers: no public `.d.ts` may reference `@nexload-sdk/payload-db`. Wrap a helper in your own typed function when you need to expose it.

## Exports

| Function | What it does |
| --- | --- |
| `claimField(req, collection, id, field, from, to)` | Sets `field` to `to` where it holds one of `from`. Returns whether a row changed. |
| `holdRow(req, collection, id, statuses)` | Holds a row in one of `statuses` until the request's transaction ends. Throws a `TypeError` when there is no open transaction: none was started, it has ended, or the adapter runs without transactions. |
| `touchRow(req, collection, id, statuses)` | Bumps `updatedAt` on a row in one of `statuses`. Needs no transaction and holds nothing. |
| `claimLease(req, collection, id, now, leaseCutoff)` | Claims a `queued` row, or a `claimed` row whose lease ran out. |
| `claimUnset(req, collection, id, field, value, statuses?)` | Sets `field` only while it is empty, so one caller wins. An empty string counts as set. |
| `endLease(req, collection, id, claimedAt, data)` | Ends a lease only if the caller still holds it, then applies `data`. |
| `transition(req, collection, id, from, data)` | Moves `status` from one of `from` to `data.status` and applies `data`. |
| `withTransaction(req, work)` | Runs `work` on the request's transaction, opening and committing one when there is none. |

Every helper runs on the request's transaction when there is one. Any other database adapter throws a `TypeError`.

`field` is a column key: the `status` of a group `delivery` is `delivery_status`. A field that the collection does not store as one column of its table (unknown, localized, `hasMany`, `array`, `blocks`, a relationship to several collections) throws a `TypeError`. Only `touchRow`, `holdRow`, `endLease` and `transition` change `updatedAt`.

## Runtime constraints

Payload server only. Requires a SQL database adapter.

`@payloadcms/db-sqlite` runs without transactions unless it gets `transactionOptions: {}`, and `holdRow` refuses there.

## Tests

`test:integration` runs on SQLite. `test:postgres` runs the same files on the database of `PAYLOAD_DB_POSTGRES_URL`, in a schema of its own:

```bash
PAYLOAD_DB_POSTGRES_URL=postgres://… pnpm exec turbo run test:integration test:postgres --filter=@nexload-sdk/payload-db
```
