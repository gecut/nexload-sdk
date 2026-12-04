---
name: payload-hooks
description: "Use when adding, reviewing or debugging transaction-safe side effects or audit logging with @nexload-sdk/payload-hooks: afterCommitPlugin, runAfterCommit, isAfterCommitInstalled, auditPlugin. Decides where SMS, email, queue, webhook or cache calls run relative to the DB commit, callback keys, and rollback. Preset options: payload-preset."
metadata:
  package: "@nexload-sdk/payload-hooks"
  audience: consumer
---

# Payload Hooks

## Purpose

Run side effects only after the database transaction commits, and keep collection audit logging truthful, with `@nexload-sdk/payload-hooks`.

## Trigger boundary

- Use when a Payload hook, endpoint or job sends an SMS, email, webhook, queue message or cache call that must not happen for a rolled-back write.
- Use when installing `afterCommitPlugin()` directly, or when a package must detect it with `isAfterCommitInstalled(payload)`.
- Use when configuring `auditPlugin` standalone (`collections`, `exclude`, `operations`, `logger`) or explaining when audit entries are written.
- Do not use for `nexloadPreset()` option choices (use `payload-preset`); the preset installs both plugins.
- Do not use for revalidation tag and path rules (use `payload-revalidate`).
- Do not use to choose log levels, event names or redaction (use `logger`).

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/payload-hooks/`, using its `README.md` for behavior and its `dist/**/*.d.ts` for the exported API. Other `@nexload-sdk/*` packages cited by source path map to their own folder under `node_modules/@nexload-sdk/`. Use the `packages/` paths only when working inside nexload-sdk itself.

- `packages/payload-hooks/src/after-commit.ts`: `afterCommitPlugin`, `runAfterCommit`, `isAfterCommitInstalled`, registry and flush rules.
- `packages/payload-hooks/src/audit-plugin.ts`: `auditPlugin`, `AUDIT_PLUGIN_ORDER` (1000), event entries, `emit` after commit.
- `packages/payload-hooks/README.md`: guarantees and caveats.
- `packages/payload-hooks/test/after-commit.test.mjs`, `test/audit-plugin.test.mjs`: executable behaviour.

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
   │     ──► same transaction: Local API call with { req }, NOT runAfterCommit
   └── Must survive a process crash
         ──► write an outbox row in the transaction; a worker delivers it. runAfterCommit is in-memory only.

3. Which key?
   ├── One effect per document      ──► `sms:order:${doc.id}`
   ├── Same key again in the same transaction ──► replaces the earlier callback (last wins, first position kept)
   └── Several effects for one doc  ──► different key per effect, or one callback loses

4. What does fn do?
   └── Enqueue or log, then return. commitTransaction awaits every callback in order, so a slow callback slows the save.
       For a new write inside fn, omit req or create a fresh one; never reuse the committed req for writes.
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

- **Commit:** callbacks for a transaction run once, in registration order, after `commitTransaction` resolved in the adapter; `commitTransaction` resolves after the last callback.
- **Rollback or failed commit:** all callbacks for that transaction are dropped.
- **No transaction:** `fn` runs on the next microtask. Register only after the write succeeded (`afterChange`, `afterDelete`, or after the Local API call returns), never in `beforeChange` or `beforeValidate`.
- **Rejected `transactionID` promise:** `fn` is dropped.
- **Failures are contained:** a throwing callback is logged at `error` with event `payload-hooks.after_commit.callback_failed` and `{ key, err }`; it never rejects the commit and never blocks later callbacks.
- **One installation per Payload instance:** listing the plugin twice installs it once.
- **Audit entries:** with the plugin installed, `payload.document.created`, `payload.document.updated` and `payload.document.deleted` are written after commit and not at all after a rollback. Without it, or without a transaction, they are written immediately. Read and auth entries are always immediate.
- **Audit is log-only:** audit hooks never change documents, never throw, and never log bodies, emails, tokens or passwords.

## Caveats

- **In-memory only:** a crash between the database commit and the callback loses the callback (and the audit entry). Use an outbox for guaranteed delivery.
- **Swallowed `COMMIT` in Drizzle adapters (Payload 3.86):** a failed `COMMIT` can still resolve, so callbacks can run in that rare case.
- **Key scope:** `key` deduplicates inside one transaction only.
- **Implicit `users` collection:** Payload creates it after plugins run, so `auditPlugin` cannot audit it. Declare the auth collection explicitly.
- **Unknown slug:** an unknown slug in `collections` or `exclude` throws `auditPlugin: unknown collection "<slug>"` at config time.
- **`logOperation` is deprecated:** replace per-collection hooks with `auditPlugin`.

## Review checklist

1. Does every hook that performs network or queue I/O for a write use `runAfterCommit`, not a direct call inside the transaction?
2. Is each callback key unique per effect and per document?
3. Do callbacks only enqueue or log, with no long network waits?
4. Is delivery that must survive a crash handled by an outbox, not by `runAfterCommit`?
5. Is the auth collection declared explicitly, so it is audited?
6. Are there alerts on `payload-hooks.after_commit.callback_failed`?

## Verification

```bash
pnpm -C packages/payload-hooks test && pnpm -C packages/payload-hooks test:integration
pnpm -C packages/payload-hooks lint
```

In a consumer project, test a rollback: make a later hook throw and assert that the side effect and the audit entry did not happen.
