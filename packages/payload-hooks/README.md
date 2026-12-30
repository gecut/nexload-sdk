# @nexload-sdk/payload-hooks

**Type-safe Payload CMS collection audit and operation logging hooks for Node.js.**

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

`@nexload-sdk/payload-hooks` attaches structured audit logging hooks to Payload CMS collections via `auditPlugin`. It solves inconsistent or missing visibility into document writes, reads, and authentication lifecycle events across collections. It is for Payload 3 backend teams who want structured, identifier-only audit logs routed through `@nexload-sdk/logger`.

What it is not:

- Not a database-backed audit trail; events are log-only and no audit records are persisted.
- Not an access control layer or data mutation hook.
- Not a full payload/body logger; document bodies, emails, and credentials are never logged.

## Philosophy

Writes log once per document; reads (off by default) log once per request: `find` logs a `count`, and `findByID` logs the document `id`. Auth events are on by default and apply only to collections with `auth` enabled.

- **IDs-only logging:** Audit entries emit collection slugs, document IDs, user IDs, and counts—never document bodies, credentials, or PII.
- **Non-blocking by design:** Logger failures are caught so logging issues never abort a database operation.
- **Additive hook attachment:** `auditPlugin` runs at `AUDIT_PLUGIN_ORDER` (`1000`) and appends hooks after existing collection hooks without altering fields.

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
import { auditPlugin } from "@nexload-sdk/payload-hooks";
import { buildConfig } from "payload";

export default buildConfig({
  plugins: [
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

Keep callbacks short—enqueue background work rather than sending network requests directly.

**How `runAfterCommit` behaves:**

- **Plugin required:** Calling `runAfterCommit` without `afterCommitPlugin()` installed on `req.payload` throws `Error("[payload-hooks] runAfterCommit requires afterCommitPlugin()")` synchronously.
- **Inside a transaction (`req.transactionID` value or `Promise`):** `fn` is stored per Payload instance under the resolved transaction ID and `key`. Re-registering the same `key` in the same transaction replaces the callback (last wins) while keeping the first registration's position. Registration order across mixed `Promise` and value transaction IDs follows resolution order.
- **No transaction or falsy resolved ID:** When `req.transactionID` is falsy (or a `Promise` that resolves to a falsy value), `fn` runs on the next microtask through the safe runner. Because there is no transaction to wait on, register `runAfterCommit` only after the write succeeds (`afterChange`/`afterDelete` or after the Local API call returns), never in `beforeChange`/`beforeValidate`.
- **Rejected `transactionID` promise:** If `req.transactionID` is a `Promise` that rejects, `fn` is dropped.
- **Commit:** When `commitTransaction(id)` resolves, stored callbacks for `id` are awaited sequentially in registration order through the safe runner, and `commitTransaction` resolves after the last callback finishes. When several callers commit the same `id`, one `COMMIT` is sent and the callbacks run once. The other callers get the result of that `COMMIT` and do not wait for the callbacks.
- **Aborted Postgres transaction:** After an SQL error Postgres saves nothing from the transaction, also when a hook or a bulk update swallows the error, and it answers the `COMMIT` without an error. When callbacks wait or a document was written in the transaction, the plugin therefore sends `select 1` before the `COMMIT`. If that fails, the callbacks that wait are dropped with the warning `payload-hooks.after_commit.transaction_aborted` and the number of `callbacks`. A callback that is registered later for a document of that transaction is dropped with `payload-hooks.after_commit.callback_dropped`. Payload still reports the save as it did before.
- **Ended transaction:** On an adapter that lists its open transactions in `db.sessions`, as the Drizzle adapters do, a registration with the ID of a transaction that has ended runs on the next microtask, because a write with that ID runs outside any transaction too.
- **Several documents on one request:** The documents of a bulk operation share `req` and its transaction. When a hook of one of them fails in a nested call with the same `req`, Payload rolls the transaction back, removes the ID from `req` and goes on with the other documents, each without a transaction. The plugin records in which transaction each document was written. A callback of a document that was rolled back is dropped with the warning `payload-hooks.after_commit.callback_dropped` and `{ key, reason: "rolled_back" }`. A callback of a document that was written after the rollback runs, and it does not wait for a transaction that another document opens on `req` by then. The same holds for a hook that catches the error of such a nested call, and for new users, drafts, autosaves, restored versions and globals. When a hook saves the same document again, for example as a draft, each of the two saves has its own result. For new users the plugin adds a `beforeChange` hook to each auth collection. When code begins a transaction itself after its write, its next callback waits for that transaction, unless the write was rolled back.
- **Callback without a known write:** When the code that calls `runAfterCommit` did not write itself, and the last write of `req` was rolled back, the callback runs with the warning `payload-hooks.after_commit.callback_unverified` and `{ key }`. An endpoint that reports a failed save is an example. See [Caveats](#caveats) for hooks that write with the database adapter.
- **Nested calls during flush:** A `runAfterCommit` call made from inside a running callback with the same `req` (same transaction ID) joins the active flush in order for a new key, or replaces a not-yet-started key in place, and is awaited before `commitTransaction` resolves. Re-registering a key that already started during the same flush is ignored. A nested call without a transaction runs on the next microtask. Use the original `req` inside a callback only to register more callbacks: for new writes, create a fresh request (or omit `req`), because `req.transactionID` still names the committed transaction until the flush ends and a write that reuses it is not rolled back on failure.
- **Registration during commit:** A registration for `id` made while the adapter is still committing joins the same queue; it runs if the commit succeeds and is dropped if it fails.
- **Rollback, commit error, or destroy:** `rollbackTransaction(id)` and a throwing `commitTransaction(id)` drop all callbacks for `id` (commit rethrows its error). A registration for `id` while the rollback is in progress is dropped with the warning `payload-hooks.after_commit.callback_dropped` and `{ key, reason: "rolled_back" }`. A rollback that arrives while the `COMMIT` is in progress does nothing: the commit decides. `db.destroy()` clears all pending callbacks for that Payload instance and a flush in progress runs none of the callbacks that waited. A registration made after the destroy is new: with the ID of a transaction that is committing or whose callbacks are running it still runs.
- **When it installs:** The plugin wraps `config.db.init`, so it is active from the moment Payload creates its database adapter. Scripts and migrations that start Payload with `disableOnInit`, and plugins that write in their `onInit`, can use it. When a plugin listed later replaces `config.db` or the adapter that it creates, it installs in `onInit` instead. A Payload object that is initialized again, for example after a failed connect, gets a new installation on its new adapter.
- **One installation per adapter:** Listing `afterCommitPlugin()` more than once installs it once; the `logger` of the plugin listed first is used. When the installation happens in `onInit`, the `logger` of the plugin listed last is used.
- **Safe runner:** Each callback runs inside `try { await fn(); }`. Failures are logged at `error` level with event `payload-hooks.after_commit.callback_failed` and `{ event, key, err }` (never document data or callback arguments) and never reject the commit.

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

### Audit entries and transactions

With `afterCommitPlugin()` installed, `payload.document.created`, `payload.document.updated` and `payload.document.deleted` entries are written after the transaction commits. A write that rolls back produces no entry. Without `afterCommitPlugin()`, or when the request has no transaction, entries are written immediately as before. Read and auth entries (`afterOperation`) are always written immediately.

### Emitted events

- `payload.document.created`
- `payload.document.updated`
- `payload.document.deleted`
- `payload.documents.listed`
- `payload.document.read`
- `payload.auth.logged_in`
- `payload.auth.password_reset_requested`
- `payload.auth.password_reset`

### Legacy `logOperation` (deprecated)

`logOperation(hookType)` logs `{ collection }` at `info` level with the hook type (`beforeChange`, `afterChange`, `afterDelete`, `afterRead`) as its message. It returns `args.data` when truthy, otherwise `args.doc` when truthy, otherwise `null`. Prefer `auditPlugin` for new code.

## API

### Root entry (`@nexload-sdk/payload-hooks`)

| Export | Kind | Summary |
| --- | --- | --- |
| `auditPlugin` | `function` | Payload plugin that attaches identifier-only audit hooks at order `1000` |
| `afterCommitPlugin` | `function` | Payload plugin that wraps transaction lifecycle to run `runAfterCommit` callbacks after commit |
| `isAfterCommitInstalled` | `function` | `isAfterCommitInstalled(payload)` returns `true` from the moment Payload creates its database adapter with `afterCommitPlugin()` in the config; lets other packages choose commit-exact behaviour without throwing |
| `runAfterCommit` | `function` | Schedule a callback to run only after `req`'s transaction commits |
| `AfterCommitCallback` | `type` | `() => void \| Promise<void>` |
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
| `operations` | `AuditOperation[]` | `["create", "update", "delete", "auth"]` | Enabled operations (`read` is off by default) |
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
> Without `afterCommitPlugin()`, write events are emitted by `afterChange` and `afterDelete` inside the operation before the database transaction commits. If the transaction later fails and rolls back, a log entry may describe a change that did not persist. Install `afterCommitPlugin()` (or use `nexloadPreset()`) to write them after commit.

> [!NOTE]
> Authentication auditing logs successful logins and password reset events; failed logins are not logged.

> [!WARNING]
> **In-memory only:** `runAfterCommit` callbacks live in process memory. A crash between database commit and callback execution loses the callback; use an outbox for guaranteed delivery.

> [!NOTE]
> **A failed `COMMIT` drops the callbacks.** This needs Payload 3.95.0 or later, the lowest version that the peer range accepts. Before that version Payload's Drizzle adapters reported a failed `COMMIT` as success, so callbacks could run for data that was not saved.

> [!WARNING]
> **Direct adapter calls in a hook:** The plugin takes the last write of the code that calls `runAfterCommit` for the data of its callback. When the first thing that a hook does is a write with `req.payload.db`, without an `await` before it, that write replaces the one of the document, also for the hooks that follow. If the transaction of the document was rolled back and the direct write was saved, a later callback for the document runs without a warning. Call `runAfterCommit` before such a write, or write with the Local API, such as `req.payload.update`. SQL that you send yourself is not seen at all.

> [!NOTE]
> **Transaction-scoped deduplication and commit latency:** `key` deduplicates only within a single transaction, and `commitTransaction` waits for all callbacks to finish, so slow callbacks slow down the save. On Postgres a transaction that writes a document or has callbacks costs one more round trip, for the check before the `COMMIT`.

## Migration

### From v2 to v3

- Install `payload` (`>=3.85.0 <4.0.0`) as a peer dependency.
- Replace manual `logOperation()` hook wiring with `auditPlugin()`.
- If you rely on Payload's implicit `users` collection, declare the auth collection explicitly in your Payload config's `collections` array. `auditPlugin` cannot see or name the implicit one.

## Related packages

- [logger](../logger/README.md) — Default structured logger used by `auditPlugin`
- [payload-preset](../payload-preset/README.md) — Composed Payload preset that bundles `auditPlugin`

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/payload-hooks/skills/`:

- `payload-hooks` — `skills/payload-hooks/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
