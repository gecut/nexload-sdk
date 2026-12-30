# payload-hooks — Optimization

Production choices for @nexload-sdk/payload-hooks.

**Topic:** optimization
**Package:** `@nexload-sdk/payload-hooks` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-hooks/optimization/
## Declare the auth collection

Declare an auth collection in the config to include it in auditing. Payload creates its implicit users collection after plugins run.

## Send network requests in the background

The save waits for each callback. Give a callback that sends a network request `{ background: true }`, and merge the work of many documents into one callback with `transactionValue`. See [merge the work of many documents](../guides/#merge-the-work-of-many-documents).

## Know the cost of the check

On Postgres, a transaction that writes a document or has callbacks costs one more round trip: a `select 1` before the `COMMIT`. Postgres answers the `COMMIT` of an aborted transaction without an error, so only this check shows that nothing was saved. SQLite and other adapters send nothing.

## Install the after-commit plugin with the audit plugin

With `afterCommitPlugin()`, write events are logged after the commit, and a write that rolls back gives none. Without it they are logged before the commit and can describe a change that was not saved.

## Leave out autosaves

A collection with autosave writes many entries while someone types. Set `skipDrafts: true` to leave them out, and read its [limits](../guides/#drafts-and-autosaves) first.

## Avoid read auditing by default

Read auditing is off by default. When enabled, `find` logs once per request with a count, while `findByID` logs the document ID.

## Treat audit output as logs

The plugin does not persist database audit records. Authentication auditing covers successful logins and password resets, not failed logins.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/index.ts).
