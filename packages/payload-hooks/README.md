# @nexload-sdk/payload-hooks

**After-commit callbacks, shared transactions and identifier-only audit logs for Payload CMS.**

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payload-hooks)](https://www.npmjs.com/package/@nexload-sdk/payload-hooks)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Payload 3](https://img.shields.io/badge/runtime-Node%20%7C%20Payload%203-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Caveats](#caveats)
- [Migration](#migration)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/payload-hooks` runs side effects and writes audit logs only for data that the database kept. It is for Payload 3 backend teams.

- **`afterCommitPlugin` and `runAfterCommit`** run a callback, such as an SMS, a webhook or a cache call, after the transaction commits, and not at all when it does not.
- **`withTransaction`** saves several writes together or none of them.
- **`auditPlugin`** logs document writes, reads and authentication events of collections and updates of globals through `@nexload-sdk/logger`.

What it is not:

- Not a job queue: callbacks live in the memory of the process, so a crash after the commit loses them.
- Not a database-backed audit trail; events are log-only and no audit records are persisted.
- Not an access control layer or data mutation hook.
- Not a full payload/body logger; document bodies, emails, and credentials are never logged.

## Philosophy

Writes log once per document and once per update of a global; reads (off by default) log once per request: `find` logs a `count`, and `findByID` logs the document `id`. Auth events are on by default and apply only to collections with `auth` enabled.

- **IDs-only logging:** Audit entries emit the slugs of collections and globals, document IDs, the ID and the collection of the user, the draft status, and counts—never document bodies, credentials, or PII.
- **Non-blocking by design:** Logger failures are caught so logging issues never abort a database operation.
- **Additive hook attachment:** `auditPlugin` runs at `AUDIT_PLUGIN_ORDER` (`1000`) and appends hooks after the existing hooks of collections and globals without altering fields.

## Install

```bash
pnpm add @nexload-sdk/payload-hooks payload
# or
npm install @nexload-sdk/payload-hooks payload
# or
yarn add @nexload-sdk/payload-hooks payload
# or
bun add @nexload-sdk/payload-hooks payload
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `payload` | `>=3.95.0 <4.0.0` | Required |

## Quick start

```ts
import { afterCommitPlugin, auditPlugin } from "@nexload-sdk/payload-hooks";
import { buildConfig } from "payload";

export default buildConfig({
  plugins: [
    afterCommitPlugin(), // audit entries of writes wait for the commit
    auditPlugin({
      operations: ["create", "update", "delete", "read", "auth"],
    }),
  ],
  // ...collections, db, secret
});
```

## Usage

### Run side effects after commit

Register `afterCommitPlugin()` once in your Payload config, then call `runAfterCommit(req, key, fn)` from any hook or endpoint that holds `req`:

```ts
import { afterCommitPlugin, runAfterCommit } from "@nexload-sdk/payload-hooks";
import { buildConfig } from "payload";

export default buildConfig({
  plugins: [afterCommitPlugin()],
  collections: [
    {
      slug: "orders",
      hooks: {
        afterChange: [
          ({ doc, req }) => {
            runAfterCommit(req, `sms:order:${doc.id}`, () =>
              sms.enqueue(orderShipped(doc)),
            );
          },
        ],
      },
      fields: [],
    },
  ],
  // ...db, secret
});
```

The save waits for each callback. Give a callback that sends a network request the option `{ background: true }`, so that the save does not wait for it:

```ts
runAfterCommit(req, `tags:${doc.id}`, () => sender.send(tags), {
  background: true,
});
```

A script or a shutdown handler waits for callbacks that still run before it closes the database:

```ts
import { flushAfterCommit } from "@nexload-sdk/payload-hooks";

const settled = await flushAfterCommit(payload, { timeoutMs: 5000 }); // false when some still run
await payload.destroy();
```

A revalidator is flushed between these two calls: see [Shutdown order](../../docs/architecture/SHUTDOWN.md), also for a CMS in `next start`.

Use one value per transaction to merge the work of many documents into one callback:

```ts
import { runAfterCommit, transactionValue } from "@nexload-sdk/payload-hooks";

const BATCH = Symbol("tags");

const tags = transactionValue(req, BATCH, () => new Set<string>());

if (tags) {
  tags.add(`product:${doc.id}`);
  runAfterCommit(req, BATCH, () => sender.send([...tags]), { background: true });
} else {
  // No open transaction, so there is nothing to merge with.
  runAfterCommit(req, Symbol("tags"), () => sender.send([`product:${doc.id}`]), {
    background: true,
  });
}
```

**When a callback runs:**

| What happens to the transaction of the data | Callback | Log entry |
| --- | --- | --- |
| It commits | Runs | None |
| It rolls back | Dropped | None for a callback that waited; `callback_dropped` for one that is registered later |
| Its `COMMIT` fails, and the save rejects | Dropped | Same as for a rollback |
| Postgres aborted it after an SQL error, also when a hook swallowed the error | Dropped | `transaction_aborted` when callbacks waited; `callback_dropped` for one that is registered later |
| In a bulk write, a nested call for one document fails and rolls it back | Dropped for each document that was written before the rollback. Runs for each one that is written after it | Same as for a rollback |
| It has ended, and `req` still has its ID | Runs on the next microtask | None |
| There is none | Runs on the next microtask | None |
| The caller wrote nothing itself, and the last write of `req` was rolled back | Runs | `callback_unverified` |

**The log events:**

| Event | Level | Fields | Meaning |
| --- | --- | --- | --- |
| `payload-hooks.after_commit.callback_failed` | `error` | `key`, `err` | A callback threw. The commit and the other callbacks are not affected. |
| `payload-hooks.after_commit.transaction_aborted` | `warn` | `callbacks`, `err` | Postgres saved nothing, so the `callbacks` that waited were dropped. |
| `payload-hooks.after_commit.callback_dropped` | `warn` | `key`, `reason: "rolled_back"` | A callback was registered for data that was rolled back. |
| `payload-hooks.after_commit.callback_unverified` | `warn` | `key` | A callback runs, but the last write of its request was rolled back. |

**The rules in detail:**

- **Plugin required:** Calling `runAfterCommit` or `transactionValue` without `afterCommitPlugin()` installed on `req.payload` throws `Error("[payload-hooks] runAfterCommit requires afterCommitPlugin()")` synchronously.
- **Inside a transaction (`req.transactionID` value or `Promise`):** `fn` is stored per Payload instance under the resolved transaction ID and `key`. Re-registering the same `key` in the same transaction replaces the callback (last wins) while keeping the first registration's position. Registration order across mixed `Promise` and value transaction IDs follows resolution order.
- **No transaction or falsy resolved ID:** When `req.transactionID` is falsy (or a `Promise` that resolves to a falsy value), `fn` runs on the next microtask through the safe runner. Because there is no transaction to wait on, register `runAfterCommit` only after the write succeeds (`afterChange`/`afterDelete` or after the Local API call returns), never in `beforeChange`/`beforeValidate`.
- **Rejected `transactionID` promise:** If `req.transactionID` is a `Promise` that rejects, `fn` is dropped.
- **Commit:** When `commitTransaction(id)` resolves, stored callbacks for `id` are awaited sequentially in registration order through the safe runner, and `commitTransaction` resolves after the last callback finishes. Background callbacks are started in the same order and not awaited. When several callers commit the same `id`, one `COMMIT` is sent and the callbacks run once. The other callers get the result of that `COMMIT` and do not wait for the callbacks.
- **Keys:** A string key is the same key for all code that uses it. A symbol belongs to the code that created it, so library code uses a symbol and two copies of a package never replace each other's callback. Log entries have the description of a symbol as `key`.
- **Background callbacks:** With `{ background: true }` the callback starts in registration order after the commit, and neither the commit nor the next callback waits for it. A failure is logged like any other. At most 100 callbacks run in the background for one Payload instance. Above that the commit waits for the callback, so load slows the writer down and drops nothing. Without a transaction a callback never holds up the save, and the option changes nothing.
- **`flushAfterCommit(payload, { timeoutMs })`:** Waits for all callbacks that have started, for the later callbacks of a commit whose callbacks run, and for those that they start. It resolves to `true` when all have settled and to `false` when some still run after `timeoutMs` (default `10_000`). A time that is not above 0 or that a timer cannot hold rejects with a `RangeError`. It does not wait for a transaction that is open or whose `COMMIT` is in progress. A callback that was registered while `req.transactionID` was still a `Promise` counts until the promise settles. Without the plugin it resolves to `true`. `db.destroy()` does not wait for callbacks, so call this first. Do not call it inside a callback: it would wait for that callback until the deadline.
- **`transactionValue(req, key, create)`:** Gives one object per key for as long as the transaction is open, also to other request objects with the same transaction. It returns `undefined` without a transaction, while `req.transactionID` is still a `Promise`, and from the moment that the `COMMIT` or `ROLLBACK` is sent. In a bulk write it follows the transaction in which the document was written, like `runAfterCommit`. The value goes away with the transaction.
- **Aborted Postgres transaction:** After an SQL error Postgres saves nothing from the transaction, also when a hook or a bulk update swallows the error, and it answers the `COMMIT` without an error. When callbacks wait or a document was written in the transaction, the plugin therefore sends `select 1` before the `COMMIT`. If that fails, the callbacks that wait are dropped with the warning `payload-hooks.after_commit.transaction_aborted` and the number of `callbacks`. A callback that is registered later for a document of that transaction is dropped with `payload-hooks.after_commit.callback_dropped`. Payload still reports the save as it did before.
- **Ended transaction:** On an adapter that lists its open transactions in `db.sessions`, as the Drizzle adapters do, a registration with the ID of a transaction that has ended runs on the next microtask, because a write with that ID runs outside any transaction too.
- **Several documents on one request:** The documents of a bulk operation share `req` and its transaction. When a hook of one of them fails in a nested call with the same `req`, Payload rolls the transaction back, removes the ID from `req` and goes on with the other documents, each without a transaction. The plugin records in which transaction each document was written. A callback of a document that was rolled back is dropped with the warning `payload-hooks.after_commit.callback_dropped` and `{ key, reason: "rolled_back" }`. A callback of a document that was written after the rollback runs, and it does not wait for a transaction that another document opens on `req` by then. The same holds for a hook that catches the error of such a nested call, and for new users, drafts, autosaves, restored versions and globals. When a hook saves the same document again, for example as a draft, each of the two saves has its own result. For new users the plugin adds a `beforeChange` hook to each auth collection. When code begins a transaction itself after its write, its next callback waits for that transaction, unless the write was rolled back.
- **Callback without a known write:** When the code that calls `runAfterCommit` did not write itself, and the last write of `req` was rolled back, the callback runs with the warning `payload-hooks.after_commit.callback_unverified` and `{ key }`. An endpoint that reports a failed save is an example. See [Caveats](#caveats) for hooks that write with the database adapter.
- **Nested calls during flush:** A `runAfterCommit` call made from inside a running callback with the same `req` (same transaction ID) joins the active flush in order for a new key, or replaces a not-yet-started key in place, and is awaited before `commitTransaction` resolves. Re-registering a key that already started during the same flush is ignored. A background callback can go on after the flush has ended. What it registers then runs on the next microtask, also under a key that has run before. Use a new symbol as key there, so that the callback runs in both cases. A nested call without a transaction runs on the next microtask. Use the original `req` inside a callback only to register more callbacks: for new writes, create a fresh request (or omit `req`), because `req.transactionID` still names the committed transaction until the flush ends and a write that reuses it is not rolled back on failure.
- **Registration during commit:** A registration for `id` made while the adapter is still committing joins the same queue; it runs if the commit succeeds and is dropped if it fails.
- **Rollback, commit error, or destroy:** `rollbackTransaction(id)` and a throwing `commitTransaction(id)` drop all callbacks for `id` (commit rethrows its error). A registration for `id` while the rollback is in progress is dropped with the warning `payload-hooks.after_commit.callback_dropped` and `{ key, reason: "rolled_back" }`. A rollback that arrives while the `COMMIT` is in progress does nothing: the commit decides. `db.destroy()` clears all pending callbacks for that Payload instance and a flush in progress runs none of the callbacks that waited. A registration made after the destroy is new: with the ID of a transaction that is committing or whose callbacks are running it still runs.
- **When it installs:** The plugin wraps `config.db.init`, so it is active from the moment Payload creates its database adapter. Scripts and migrations that start Payload with `disableOnInit`, and plugins that write in their `onInit`, can use it. When a plugin listed later replaces `config.db` or the adapter that it creates, it installs in `onInit` instead. A Payload object that is initialized again, for example after a failed connect, gets a new installation on its new adapter.
- **One installation per adapter:** Listing `afterCommitPlugin()` more than once installs it once; the `logger` of the plugin listed first is used. When the installation happens in `onInit`, the `logger` of the plugin listed last is used.
- **Safe runner:** Each callback runs inside `try { await fn(); }`. Failures are logged at `error` level with event `payload-hooks.after_commit.callback_failed` and `{ event, key, err }` (never document data or callback arguments) and never reject the commit.

### Save several writes together

`withTransaction(req, work)` runs `work` in the transaction of `req`. It opens one when there is none, commits it after `work` and rolls it back when `work` throws. Give `req` to every operation inside:

```ts
import { runAfterCommit, withTransaction } from "@nexload-sdk/payload-hooks";
import { createLocalReq } from "payload";

const req = await createLocalReq({}, payload);

const order = await withTransaction(req, async () => {
  const created = await payload.create({ collection: "orders", data, req });
  await payload.update({ collection: "carts", id: cartId, data: { status: "ordered" }, req });
  runAfterCommit(req, `mail:${created.id}`, () => mailer.enqueue(created.id));

  return created;
});
```

- **Result:** The call that opened the transaction resolves to the value of `work` after the `COMMIT` and the after-commit callbacks. It rejects with the error of `work` or of a failed `COMMIT`.
- **Joined transaction:** When `req` already has a transaction, as in a hook or inside another `withTransaction`, the call joins it. The one that opened it commits or rolls back. A joined call does not wait for that, so it can resolve for data that is rolled back later.
- **Caught errors:** A nested operation with the same `req` that fails rolls the whole transaction back, also when `work` catches its error. The call that opened the transaction and every joined one then reject with `[payload-hooks] withTransaction: the transaction ended before the work finished`. What `work` writes after such a failure runs outside the transaction and stays saved, so let the error through.
- **Aborted Postgres transaction:** An SQL error that `work` catches also makes Postgres save nothing. The call that opened the transaction sends `select 1` before the `COMMIT` and rejects with `The transaction was rolled back before its commit, because an operation inside it failed.` and the database error as `cause`. A joined call does not check this.
- **Ended transaction:** When `req` still names a transaction that has ended, `work` does not run and the call rejects at once with `[payload-hooks] withTransaction: the transaction of the request has already ended, so use a new request`. This is so in a callback that the commit waits for, whether Payload or `withTransaction` opened the transaction. A background callback can go on after the request has given up the ID, and its call then opens a transaction of its own. Use a new request in both cases.
- **Callbacks in another async context:** `withTransaction` recognises such a callback by its async context. Inside a transaction that `withTransaction` opened, the check does not see a callback that was wrapped with `AsyncResource.bind` or `AsyncLocalStorage.snapshot()`, or work that the callback gives to a queue started earlier and awaits. Called there with the request of the commit, `withTransaction` waits for the commit, which waits for the callback: the data is saved, but neither ever settles and nothing is logged. Use a new request there.
- **Parallel calls:** Calls with one `req` that run at the same time share one transaction. The call that opened it waits for the others before it commits or rolls back. This also holds for the functions of `payment` and `sms` that take `req`, and for a second copy of this package. When one of them fails, the others are saved only if the failure did not end the transaction. When the call that opened the transaction fails, a joined one that finished before still resolves, although nothing is saved. So give independent work its own `req`, and do not read the results of `Promise.allSettled` as saved or not saved. A call that starts while the transaction is ending waits, also for the callbacks, and then opens its own. The hooks of a Payload operation do not get this wait: Payload commits its own transaction when the operation ends.
- **No transactions:** When the adapter has them turned off (`transactionOptions: false`, the default on SQLite), it only runs `work`, and each write is saved on its own.
- **Failed `BEGIN`:** The call rejects with the error of the database, and `work` does not run. A later call with the same `req` asks the database again.

It does not need `afterCommitPlugin()`.

### Filtering collections

Target specific collections or exclude noisy ones:

```ts
import { auditPlugin } from "@nexload-sdk/payload-hooks";

export const audit = auditPlugin({
  collections: ["orders", "products", "users"],
  exclude: [],
});
```

An unknown slug in `collections` or `exclude` throws `auditPlugin: unknown collection "<slug>"` at config time.

### Globals

Each update of a global writes `payload.global.updated` when `operations` has `"update"`. Name the globals to audit, or turn them off with `false`:

```ts
import { auditPlugin } from "@nexload-sdk/payload-hooks";

export const audit = auditPlugin({ globals: ["store-settings"] });
```

An unknown slug in `globals` throws `auditPlugin: unknown global "<slug>"` at config time. `exclude` is for collections only. Reads of globals are not logged.

### Drafts and autosaves

Entries of created and updated documents and of updated globals have the `status` that was saved, `"draft"` or `"published"`. An autosave gives one entry each time, so a collection with autosave writes many while someone types. `skipDrafts: true` leaves out the updates that save a draft over a draft:

```ts
import { auditPlugin } from "@nexload-sdk/payload-hooks";

export const audit = auditPlugin({ skipDrafts: true });
```

A new document, a publish, a draft over a published document, a restored version, and a move into or out of the trash are still logged. An unpublish is left out when draft saves came between it and the last publish, because Payload gives its hooks the same arguments as for a draft save. The first draft of a global that was never saved is left out as well, because Payload reads such a global as a draft. Keep the default when you need these entries.

### Audit entries and transactions

With `afterCommitPlugin()` installed, `payload.document.created`, `payload.document.updated`, `payload.document.deleted` and `payload.global.updated` entries are written after the transaction commits. A write that rolls back produces no entry. Without `afterCommitPlugin()`, or when the request has no transaction, entries are written immediately as before. Read and auth entries (`afterOperation`) are always written immediately.

### Emitted events

| Event | Fields |
| --- | --- |
| `payload.document.created`, `payload.document.updated` | `collection`, `operation`, `id`, user, `status` |
| `payload.document.deleted` | `collection`, `operation`, `id`, user |
| `payload.global.updated` | `global`, `operation`, user, `status` |
| `payload.documents.listed` | `collection`, `operation`, `count`, user |
| `payload.document.read` | `collection`, `operation`, `id`, user |
| `payload.auth.logged_in`, `payload.auth.password_reset` | `collection`, `operation`, user |
| `payload.auth.password_reset_requested` | `collection`, `operation` |

- **User:** `userId` and `userCollection`, the slug of the auth collection of that user. Two auth collections can have users with the same ID. Both are left out when the request has no user, as in a script.
- **`status`:** `_status` of the saved document. It is left out when the collection or global has no drafts, when `select` leaves the field out of the result, and when it is an object with a status per locale.
- **Password reset request:** Payload saves the reset token with an update, so `forgotPassword` also writes `payload.document.updated` for that user.

### Legacy `logOperation` (deprecated)

`logOperation(hookType)` logs `{ collection }` at `info` level with the hook type (`beforeChange`, `afterChange`, `afterDelete`, `afterRead`) as its message. `beforeChange` returns `args.data` and the other hook types return `args.doc`, or `null` when there is none. Prefer `auditPlugin` for new code.

## API

### Root entry (`@nexload-sdk/payload-hooks`)

| Export | Kind | Summary |
| --- | --- | --- |
| `auditPlugin` | `function` | Payload plugin that attaches identifier-only audit hooks to collections and globals at order `1000` |
| `afterCommitPlugin` | `function` | Payload plugin that wraps transaction lifecycle to run `runAfterCommit` callbacks after commit |
| `isAfterCommitInstalled` | `function` | `isAfterCommitInstalled(payload)` returns `true` from the moment Payload creates its database adapter with `afterCommitPlugin()` in the config; lets other packages choose commit-exact behaviour without throwing |
| `runAfterCommit` | `function` | Schedule a callback to run only after `req`'s transaction commits |
| `flushAfterCommit` | `function` | Wait for running callbacks; `false` when some still run at the deadline |
| `transactionValue` | `function` | One value per key for as long as `req`'s transaction is open |
| `withTransaction` | `function` | Run work in `req`'s transaction, or in a new one; the call that opened it rejects when the data was not saved |
| `AfterCommitCallback` | `type` | `() => void \| Promise<void>` |
| `AfterCommitKey` | `type` | `string \| symbol` |
| `RunAfterCommitOptions` | `type` | `{ background?: boolean }`, default `false` |
| `FlushAfterCommitOptions` | `type` | `{ timeoutMs?: number }`, default `10_000` |
| `AfterCommitPluginOptions` | `type` | Configuration options for `afterCommitPlugin` (`{ logger?: Pick<Logger, "error" \| "warn"> }`) |
| `AUDIT_PLUGIN_ORDER` | `const` | Plugin execution order (`1000`) |
| `AuditPluginOptions` | `type` | Configuration options for `auditPlugin` |
| `AuditOperation` | `type` | `"create" \| "update" \| "delete" \| "read" \| "auth"` |
| `logOperation` | `function` | Deprecated per-hook operation logger |

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `collections` | `"all" \| string[]` | `"all"` | Collection slugs to audit, or `"all"` (unknown slugs throw at config time) |
| `exclude` | `string[]` | `[]` | Collection slugs to skip (unknown slugs throw at config time) |
| `globals` | `"all" \| string[] \| false` | `"all"` | Global slugs to audit, `"all"`, or `false` for none (unknown slugs throw at config time) |
| `operations` | `AuditOperation[]` | `["create", "update", "delete", "auth"]` | Enabled operations (`read` is off by default); globals need `update` |
| `skipDrafts` | `boolean` | `false` | Leaves out updates that save a draft over a draft |
| `logger` | `{ info: ... }` | `@nexload-sdk/logger` default | Custom logger with an `info` method |

## Runtime and compatibility

- **Module format:** ESM only. `require()` also loads it on the supported Node versions.
- **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
- **Runtime:** Node.js / Payload 3 server configuration only.
- **Payload version:** `>=3.95.0 <4.0.0`.

## Caveats

> [!WARNING]
> Payload creates its implicit default `users` auth collection during config sanitization, **after** plugins run. It cannot be audited automatically or named in `collections` or `exclude`. Declare your auth collection explicitly to audit auth and write events.

> [!WARNING]
> Without `afterCommitPlugin()`, write events, also those of globals, are emitted by `afterChange` and `afterDelete` inside the operation before the database transaction commits. If the transaction later fails and rolls back, a log entry may describe a change that did not persist. Install `afterCommitPlugin()` (or use `nexloadPreset()`) to write them after commit.

> [!NOTE]
> Authentication auditing logs successful logins and password reset events; failed logins are not logged.

> [!WARNING]
> **In-memory only:** `runAfterCommit` callbacks live in process memory. A crash between database commit and callback execution loses the callback; use an outbox for guaranteed delivery.

> [!NOTE]
> **A failed `COMMIT` drops the callbacks.** This needs Payload 3.95.0 or later, the lowest version that the peer range accepts. Before that version Payload's Drizzle adapters reported a failed `COMMIT` as success, so callbacks could run for data that was not saved.

> [!WARNING]
> **Direct adapter calls in a hook:** The plugin takes the last write of the code that calls `runAfterCommit` for the data of its callback. When the first thing that a hook does is a write with `req.payload.db`, without an `await` before it, that write replaces the one of the document, also for the hooks that follow. If the transaction of the document was rolled back and the direct write was saved, a later callback for the document runs without a warning. Call `runAfterCommit` before such a write, or write with the Local API, such as `req.payload.update`. SQL that you send yourself is not seen at all.

> [!NOTE]
> **Transaction-scoped deduplication and commit latency:** `key` deduplicates only within a single transaction, and `commitTransaction` waits for all callbacks that are not in the background, so slow callbacks slow down the save. On Postgres a transaction that writes a document or has callbacks costs one more round trip, for the check before the `COMMIT`.

## Migration

### From v3 to v4

- Update `payload-hooks`, `payload-revalidate`, `payload-preset` and `payment` together. A copy of version 3 does not find the installation of version 4, so its `runAfterCommit` throws.
- Give `afterCommitPlugin({ logger })` a logger with `error` and `warn`. When the plugin is listed twice, the first `logger` is used, not the last.
- Give a callback that sends a network request `{ background: true }`, so that the save no longer waits for it.
- `auditPlugin()` also logs updates of globals. Set `globals: false` to turn that off. Entries have the new fields `userCollection` and `status`, and entries of reads have the user, so change a test that compares whole entries.
- `logOperation("afterChange")` returns the document and not the submitted data.

### From v2 to v3

- Install `payload` (`>=3.85.0 <4.0.0`) as a peer dependency.
- Replace manual `logOperation()` hook wiring with `auditPlugin()`.
- If you rely on Payload's implicit `users` collection, declare the auth collection explicitly in your Payload config's `collections` array. `auditPlugin` cannot see or name the implicit one.

## Related packages

- [logger](../logger/README.md) — Default structured logger used by `auditPlugin`
- [payload-preset](../payload-preset/README.md) — Composed Payload preset that installs `afterCommitPlugin` and `auditPlugin`
- [payload-revalidate](../payload-revalidate/README.md) — Sends its cache revalidation after the commit when `afterCommitPlugin` is installed

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/payload-hooks/skills/`:

- `payload-hooks` — `skills/payload-hooks/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
