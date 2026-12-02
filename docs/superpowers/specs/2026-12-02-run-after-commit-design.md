# `runAfterCommit` for Payload (design)

Status: proposed. Package: `@nexload-sdk/payload-hooks`.
Inputs: [IDEAS-TEMP.md §10](../../../IDEAS-TEMP.md), [round-2 synthesis "Watch"](../../research/recurring-patterns/SYNTHESIS-ROUND2.md),
prior art `persianpartshop.ir/apps/cms/src/lib/committed-sms.ts`.

## Intent

Run a side effect (enqueue an SMS, emit an event, ping a cache) only after the database
transaction that produced it commits, and never after it rolls back. Today a hook that sends
"your order shipped" can fire for an order whose transaction later rolls back. One shared
primitive gives SMS, a future outbox and other packages the same guarantee.

## Goals

- `runAfterCommit(req, key, fn)` callable from any Payload hook or endpoint that holds `req`.
- Callbacks run after commit, in registration order; discarded on rollback.
- Deduplicated by `key` within one transaction (last registration wins, so the callback sees the
  newest state).
- Works on SQLite and PostgreSQL adapters, and with nested Local API calls sharing `req`.

## Non-goals

- Durability: if the process dies between commit and the callback, the callback is lost
  (accepted by the owner). Guaranteed delivery belongs to a future outbox.
- Retries, timeouts or scheduling of callbacks.
- Migrating `@nexload-sdk/payload-revalidate` onto this primitive (separate decision).

## Anti-goals

- A callback that runs for a rolled-back write.
- A failing callback that fails the user's save or hides the error.

## Approaches

| Approach | Trade-off | Decision |
|---|---|---|
| A. Plugin wraps `payload.db.commitTransaction` and `rollbackTransaction` | Exact for rollbacks; on Payload's Drizzle adapter a failed `COMMIT` is swallowed by the adapter itself, so callbacks still run in that rare case | **Chosen** |
| B. A plus a replacement Postgres `beginTransaction` that owns completion (as persianpart does) | Exact commit failures, but copies adapter internals that change between Payload minors; SQLite stays approximate | Rejected: maintenance cost for a rare case |
| C. `withTransaction(fn)` helper owned by the caller | Does not cover transactions Payload operations open themselves | Rejected |

Verified on Payload 3.86: `afterOperation` runs before `commitTransaction`
(`collections/operations/updateByID.js:152,165`), so no built-in hook fires after commit;
`@payloadcms/drizzle` `beginTransaction` catches the transaction promise, so `commitTransaction`
resolves even when `COMMIT` fails.

## Design

```ts
import { afterCommitPlugin, runAfterCommit } from "@nexload-sdk/payload-hooks";

plugins: [afterCommitPlugin()]

afterChange: [({ doc, req }) => {
  runAfterCommit(req, `sms:order:${doc.id}`, () => sms.enqueue(orderShipped(doc)));
}]
```

- `afterCommitPlugin(options?: { logger?: Logger }): Plugin` adds an `onInit` step (preserving
  the consumer's `onInit`) that wraps the adapter's `commitTransaction` and `rollbackTransaction`
  once per Payload instance. Pending callbacks live in a per-instance map keyed by the resolved
  transaction id (`req.transactionID` may be a `Promise`).
- `runAfterCommit(req, key, fn: () => void | Promise<void>): void`
  - Throws `Error("[payload-hooks] runAfterCommit requires afterCommitPlugin()")` when the plugin is
    not installed on `req.payload` (fail loud: a silent no-op would hide lost side effects).
  - With an open transaction: stores `fn` under its id and `key` (last wins).
  - Without a transaction (adapter without transactions, or a call outside one): the write is
    already persisted, so `fn` runs on the next microtask, with the same error handling.
- After a successful commit the wrapper awaits the callbacks one by one in registration order.
  Each error is caught and logged (`payload-hooks.after_commit.callback_failed`, with `key`, no
  payload data); later callbacks still run; the commit itself still resolves. Callbacks should be
  short (enqueue work, not send it).
- After rollback, or when the wrapped commit throws, the callbacks are dropped and the original
  error is re-thrown.
- `destroy` clears the pending map.

## Constraints

- Peer `payload >=3.85.0 <4.0.0`, same as the rest of the Payload suite; logging through
  `@nexload-sdk/logger` (logger skill applies).
- Document the swallowed-`COMMIT` limitation and the in-memory (non-durable) guarantee in the
  package README and docs guide.

## Left to the builder

File layout inside `payload-hooks`, internal names, test fixture shape (SQLite always; PostgreSQL
behind an env URL, as in `payload-revalidate`), changeset wording.
