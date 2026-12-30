---
name: payload-hooks
description: "Use when adding, reviewing or debugging transaction-safe side effects or audit logging with @nexload-sdk/payload-hooks: runAfterCommit, background callbacks, flushAfterCommit, transactionValue, withTransaction, auditPlugin. Decides where SMS, webhook or cache calls run relative to the DB commit, keys, and rollback. Preset options: payload-preset."
metadata:
  package: "@nexload-sdk/payload-hooks"
  audience: consumer
---

# Payload Hooks

## Purpose

Run side effects only for data that the database kept, save several writes together, and keep the audit log truthful, with `@nexload-sdk/payload-hooks`.

## Trigger boundary

- Use when a Payload hook, endpoint or job sends an SMS, email, webhook, queue message or cache call that must not happen for a rolled-back write.
- Use when installing `afterCommitPlugin()` directly, or when a package must detect it with `isAfterCommitInstalled(payload)`.
- Use when several writes must be saved together or not at all (`withTransaction`).
- Use when a script or a shutdown handler must wait for callbacks (`flushAfterCommit`), or when slow callbacks hold up a save.
- Use when configuring `auditPlugin` standalone (`collections`, `exclude`, `globals`, `operations`, `skipDrafts`, `logger`) or explaining when audit entries are written.
- Do not use for `nexloadPreset()` option choices (use `payload-preset`); the preset installs both plugins.
- Do not use for revalidation tag and path rules (use `payload-revalidate`).
- Do not use to choose log levels, event names or redaction (use `logger`).

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/payload-hooks/`, using its `README.md` for behavior and its `dist/**/*.d.ts` for the exported API. Other `@nexload-sdk/*` packages cited by source path map to their own folder under `node_modules/@nexload-sdk/`. Use the `packages/` paths only when working inside nexload-sdk itself.

- `packages/payload-hooks/src/after-commit.ts`: the public functions and their types.
- `packages/payload-hooks/src/instance.ts`, `src/transactions.ts`: commit, rollback, registration, and the check for an aborted Postgres transaction.
- `packages/payload-hooks/src/write-records.ts`: in which transaction a document was written, which separates the documents of a bulk write.
- `packages/payload-hooks/src/callback-runner.ts`: background callbacks, their bound of 100, and `flushAfterCommit`.
- `packages/payload-hooks/src/with-transaction.ts`: `withTransaction`.
- `packages/payload-hooks/src/audit-plugin.ts`, `src/audit-entries.ts`: `auditPlugin`, `AUDIT_PLUGIN_ORDER` (1000), event entries.
- `packages/payload-hooks/README.md`: the table of outcomes, log events, guarantees and caveats.
- `packages/payload-hooks/test/`: executable behaviour; `test/integration/` runs on SQLite and Postgres.

## Required inspection

1. Read `packages/payload-hooks/README.md` and `src/index.ts`.
2. Inspect the consuming `payload.config.ts`: is `afterCommitPlugin()` present, directly or through `nexloadPreset()` with `afterCommit` not `false`?
3. Find every hook that performs I/O (`afterChange`, `afterDelete`, `afterOperation`, endpoint handlers) and check where it runs relative to the transaction.

## Decision flow

```
1. Is the plugin installed?
   ├── nexloadPreset() in plugins, afterCommit not false ──► yes, nothing to add
   ├── no preset                                          ──► plugins: [afterCommitPlugin()]
   └── library code that may run without it               ──► guard with isAfterCommitInstalled(req.payload);
                                                              runAfterCommit throws when the plugin is missing

2. Where does the side effect go?
   ├── Must not happen if the write rolls back (SMS, email, webhook, queue, payment follow-up)
   │     ──► runAfterCommit(req, key, fn) from afterChange / afterDelete
   ├── Must be atomic with the write (stock decrement, ledger row)
   │     ├── inside a hook                ──► Local API call with { req }, NOT runAfterCommit
   │     └── several writes in an endpoint, job or script
   │                                      ──► withTransaction(req, work), with { req } on every operation inside
   └── Must survive a process crash
         ──► write an outbox row in the transaction; a worker delivers it. runAfterCommit is in-memory only.

3. Which key?
   ├── One effect per document      ──► `sms:order:${doc.id}`
   ├── Library code                 ──► a symbol, so two copies of a package never replace each other's callback
   ├── Same key again in the same transaction ──► replaces the earlier callback (last wins, first position kept)
   └── Several effects for one doc  ──► different key per effect, or one callback loses

4. What does fn do?
   ├── Enqueues or logs, then returns ──► default. The save waits for each callback in order.
   ├── Sends a network request        ──► { background: true }. The save does not wait. At most 100 run at a time for
   │                                      one Payload instance; above that the commit waits, and nothing is dropped.
   ├── Same request for many documents ─► collect them with transactionValue(req, SYMBOL, () => new Set()) and register
   │                                      one background callback under that symbol. Undefined means no open transaction:
   │                                      send for this document alone.
   └── Writes documents               ──► omit req or create a fresh one; never reuse the committed req for writes.

5. Does the process end after the work (script, migration, shutdown)?
   └── let requests finish ──► await flushAfterCommit(payload, { timeoutMs }) ──► await payload.destroy()
       false means that callbacks still ran at the deadline. Never call it inside a callback.
       Server, revalidator and next start: https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md
```

```ts
import { afterCommitPlugin, runAfterCommit } from "@nexload-sdk/payload-hooks";

export default buildConfig({
  plugins: [afterCommitPlugin()],
  collections: [{
    slug: "orders",
    hooks: {
      afterChange: [({ doc, req }) => {
        runAfterCommit(req, `sms:order:${doc.id}`, () => sms.enqueue(orderShipped(doc)));

        return doc;
      }],
    },
    fields: [],
  }],
});
```

## Invariants and guarantees

- **Commit:** callbacks for a transaction run once, in registration order, after `commitTransaction` resolved in the adapter; `commitTransaction` resolves after the last one. It starts background callbacks in the same order and does not wait for them.
- **Rollback or failed commit:** all callbacks for that transaction are dropped.
- **Aborted Postgres transaction:** Postgres answers its `COMMIT` without an error but saves nothing, also when a hook swallowed the SQL error. The plugin sends `select 1` before the `COMMIT` of a transaction that writes or has callbacks, and drops the callbacks with `payload-hooks.after_commit.transaction_aborted` (`warn`, `{ callbacks, err }`).
- **Nested failure in a bulk write:** when a nested call with the same `req` fails, Payload rolls back every document written so far and goes on with the others. Callbacks of the rolled-back documents are dropped; one that is registered after the rollback logs `payload-hooks.after_commit.callback_dropped` (`warn`, `{ key, reason: "rolled_back" }`). Callbacks of documents written after the rollback run. A bulk update works on its documents at the same time, so their order does not tell which ones were saved.
- **Unknown write:** when the caller wrote nothing itself and the last write of `req` was rolled back, the callback runs and logs `payload-hooks.after_commit.callback_unverified` (`warn`, `{ key }`).
- **Ended transaction ID:** `fn` runs on the next microtask, because a write with that ID runs outside any transaction too.
- **No transaction:** `fn` runs on the next microtask. Register only after the write succeeded (`afterChange`, `afterDelete`, or after the Local API call returns), never in `beforeChange` or `beforeValidate`.
- **Rejected `transactionID` promise:** `fn` is dropped.
- **Failures are contained:** a throwing callback is logged at `error` with event `payload-hooks.after_commit.callback_failed` and `{ key, err }`; it never rejects the commit and never blocks later callbacks.
- **Installation:** the plugin installs when Payload creates its database adapter, so `onInit` hooks, scripts and migrations with `disableOnInit` have it. Listing it twice installs it once, with the first `logger`, which needs `error` and `warn`.
- **`withTransaction`:** joins the transaction of `req` or opens one. The call that opened it waits for the joined ones, also those of `payment` and `sms`, and rejects when the data was not saved, also when `work` caught the error. A joined call can resolve for data that is rolled back later. In an after-commit callback with the request of the commit it rejects at once and does not run `work`; one bound to another async context (`AsyncResource.bind`, `AsyncLocalStorage.snapshot()`, an awaited queue) can wait for ever instead, so always use a new request there. Without adapter transactions (the SQLite default) it only runs `work`.
- **Audit entries:** with the plugin installed, `payload.document.created`, `payload.document.updated`, `payload.document.deleted` and `payload.global.updated` are written after commit and not at all after a rollback. Without it, or without a transaction, they are written immediately. Read and auth entries are always immediate.
- **Audit fields:** entries name the user with `userId` and `userCollection`; created and updated documents and globals have the saved `status`. `skipDrafts: true` leaves out drafts saved over drafts, and also an unpublish after draft saves and the first draft of a global that was never saved.
- **Audit is log-only:** audit hooks never change documents, never throw, and never log bodies, emails, tokens or passwords.

## Caveats

- **In-memory only:** a crash between the database commit and the callback loses the callback (and the audit entry). Use an outbox for guaranteed delivery.
- **A failed `COMMIT` needs Payload 3.95.0 or later:** older versions reported it as success, so callbacks could run. The peer range excludes them.
- **Key scope:** `key` deduplicates inside one transaction only.
- **Implicit `users` collection:** Payload creates it after plugins run, so `auditPlugin` cannot audit it. Declare the auth collection explicitly.
- **Unknown slug:** an unknown slug in `collections` or `exclude` throws `auditPlugin: unknown collection "<slug>"` at config time, and one in `globals` throws `auditPlugin: unknown global "<slug>"`.
- **Direct adapter writes in a hook:** a write with `req.payload.db` before the first `await` of a hook replaces the write of the document. If the document was rolled back and that write was saved, a later callback for the document runs without a warning. Register first, or write with the Local API. Raw SQL is not seen at all.
- **Mixed versions:** a copy of version 3 does not find the installation of version 4. Update `payload-hooks`, `payload-revalidate`, `payload-preset` and `payment` together.
- **`logOperation` is deprecated:** replace per-collection hooks with `auditPlugin`.

## Review checklist

1. Does every hook that performs network or queue I/O for a write use `runAfterCommit`, not a direct call inside the transaction?
2. Is each callback key unique per effect and per document?
3. Does every callback that sends a network request have `{ background: true }`, and are requests of many documents merged?
4. Is delivery that must survive a crash handled by an outbox, not by `runAfterCommit`?
5. Is the auth collection declared explicitly, so it is audited?
6. Do scripts and shutdown handlers call `flushAfterCommit` before `payload.destroy()`?
7. Does `work` of `withTransaction` pass `req` to every operation, and let errors through?
8. Are there alerts on `payload-hooks.after_commit.callback_failed` and `payload-hooks.after_commit.transaction_aborted`?

## Verification

```bash
pnpm exec turbo run test test:integration lint --filter=@nexload-sdk/payload-hooks
```

In a consumer project, test a rollback: make a later hook throw and assert that the side effect and the audit entry did not happen.
