# Production Guides & Recipes

After-commit callbacks, transactions, audit options, events, and migration.

**Topic:** guides
**Package:** `@nexload-sdk/payload-hooks` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-hooks/guides/
## Run side effects after commit

Register `afterCommitPlugin()` once in your Payload config, then call `runAfterCommit(req, key, fn)` from any hook or endpoint that holds `req`:

```ts
import { afterCommitPlugin, runAfterCommit } from "@nexload-sdk/payload-hooks";

const plugins = [afterCommitPlugin()];

// Inside a collection hook:
afterChange: [
  ({ doc, req }) => {
    runAfterCommit(req, `sms:order:${doc.id}`, () =>
      sms.enqueue(orderShipped(doc)),
    );
  },
];
```

Without the plugin `runAfterCommit` throws `Error("[payload-hooks] runAfterCommit requires afterCommitPlugin()")`. Register only after the write succeeded: in `afterChange`, in `afterDelete`, or after the Local API call returns. Never register in `beforeChange` or `beforeValidate`.

### When a callback runs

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

The documents of a bulk write share one request and one transaction. When a nested call with the same `req` fails, Payload rolls the transaction back, removes its ID from `req` and goes on with the other documents. The plugin records in which transaction each document was written, so each callback follows its own document.

### Log events

| Event | Level | Fields |
| --- | --- | --- |
| `payload-hooks.after_commit.callback_failed` | `error` | `key`, `err` |
| `payload-hooks.after_commit.transaction_aborted` | `warn` | `callbacks`, the number that was dropped, and `err` |
| `payload-hooks.after_commit.callback_dropped` | `warn` | `key`, `reason: "rolled_back"` |
| `payload-hooks.after_commit.callback_unverified` | `warn` | `key` |

A callback that throws never fails the save and never stops the next callback.

### Installation

The plugin installs when Payload creates its database adapter. It is therefore active before any `onInit`, and in scripts and migrations that start Payload with `disableOnInit`. When you list it more than once, it installs once and uses the `logger` of the plugin listed first. When a plugin listed later replaces `config.db`, it installs in `onInit` instead, and the `logger` listed last is used.

`isAfterCommitInstalled(payload)` lets library code work with and without the plugin.

### Keys

* In one transaction, a second registration with the same key replaces the first one and keeps its position. Give each effect of a document its own key.
* A string is the same key for all code that uses it. Library code uses a symbol, so two copies of a package never replace each other's callback.
* A key has no meaning across transactions.

### Do not hold up the save

The save waits for each callback, one after the other. Give a callback that sends a network request the option `background`:

```ts
runAfterCommit(req, `tags:${doc.id}`, () => sender.send(tags), {
  background: true,
});
```

The callback then starts after the commit, and neither the save nor the next callback waits for it. At most 100 callbacks run in the background for one Payload instance. Above that the commit waits for the next one, so load slows the writer down and drops nothing.

### Merge the work of many documents

`transactionValue(req, key, create)` keeps one object per key for as long as the transaction is open. With it, a bulk update of 500 products sends one request and not 500:

```ts
import { runAfterCommit, transactionValue } from "@nexload-sdk/payload-hooks";

const BATCH = Symbol("tags");

// Inside a collection hook:
afterChange: [
  ({ doc, req }) => {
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
  },
];
```

### Wait for callbacks before the process ends

`payload.destroy()` does not wait for callbacks. A script or a shutdown handler calls `flushAfterCommit` first:

```ts
import { flushAfterCommit } from "@nexload-sdk/payload-hooks";

const settled = await flushAfterCommit(payload, { timeoutMs: 5000 }); // false when some still run
await payload.destroy();
```

It does not wait for a transaction that has not committed, so let open requests finish before you call it. Never call it inside a callback: it would wait for that callback until the deadline, which is 10 seconds by default. A revalidator is flushed between the two calls: see [Shutdown order](https://github.com/gecut/nexload-sdk/blob/main/docs/architecture/SHUTDOWN.md), also for a CMS in `next start`.

### Limits

* **In memory only:** A crash between the commit and the callback loses the callback. Write an outbox row in the transaction when delivery must survive a crash.
* **New writes inside a callback:** Leave `req` out or create a new request. `req` still names the committed transaction, so a write that uses it is not rolled back on failure, and `withTransaction` rejects at once without running `work`. In a callback that is bound to another async context (`AsyncResource.bind`, `AsyncLocalStorage.snapshot()`, an awaited queue) it can wait for ever instead, because it does not recognise the callback. Use the original `req` only to register more callbacks.
* **Direct adapter writes in a hook:** The plugin takes the last write of the code that calls `runAfterCommit` for the data of its callback. A write with `req.payload.db` that a hook makes before its first `await` replaces the write of the document. If the document was rolled back and that write was saved, a later callback for the document runs without a warning. Call `runAfterCommit` first, or write with the Local API. SQL that you send yourself is not seen at all.

## Save several writes together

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

The call that opened the transaction rejects when the data was not saved, also when `work` caught the error that ended the transaction. Do not catch the error of a nested operation: what `work` writes after it runs outside the transaction and stays saved. Calls with one `req` that run at the same time share one transaction, and the call that opened it waits for the others, also for the functions of `payment` and `sms`. A joined call does not wait for the one that opened the transaction, so it can resolve for data that is rolled back later. Give independent work its own `req`. When the adapter has transactions turned off, which is the default on SQLite, it only runs `work`. It does not need `afterCommitPlugin()`.

## Audit options

| Option | Default | Behavior |
| --- | --- | --- |
| `collections` | `"all"` | All collections or an array of slugs. |
| `exclude` | `[]` | Collection slugs to skip. |
| `globals` | `"all"` | All globals, an array of slugs, or `false` for none. |
| `operations` | `["create", "update", "delete", "auth"]` | Enabled operations; add `"read"` to audit reads. Globals need `"update"`. |
| `skipDrafts` | `false` | Leaves out updates that save a draft over a draft, such as autosaves. |
| `logger` | SDK default logger | Custom logger with an `info` method. |

An unknown slug in `collections`, `exclude` or `globals` throws at config time. The plugin runs at order 1000 and appends hooks after existing hooks. Writes log once per document and once per update of a global. Reads are off by default; when enabled, each request produces one list summary or single-read event. Auth auditing is on by default for auth collections; failed logins are not logged. Logging failures do not interrupt operations. Events contain identifiers and counts, never document bodies, emails, tokens, or other credentials.

## Events

| Event | Fields |
| --- | --- |
| `payload.document.created`, `payload.document.updated` | `collection`, `operation`, `id`, user, `status` |
| `payload.document.deleted` | `collection`, `operation`, `id`, user |
| `payload.global.updated` | `global`, `operation`, user, `status` |
| `payload.documents.listed` | `collection`, `operation`, `count`, user |
| `payload.document.read` | `collection`, `operation`, `id`, user |
| `payload.auth.logged_in`, `payload.auth.password_reset` | `collection`, `operation`, user |
| `payload.auth.password_reset_requested` | `collection`, `operation` |

* **User:** `userId` and `userCollection`, the slug of the auth collection of that user. Two auth collections can have users with the same ID. Both are left out when the request has no user, as in a script.
* **`status`:** The `_status` that was saved, `"draft"` or `"published"`. It is left out when the collection or global has no drafts, when `select` leaves the field out, and when the status is kept per locale.

Write event IDs may be absent. List events include a count rather than document contents or IDs.

## Drafts and autosaves

An autosave gives one entry each time. `auditPlugin({ skipDrafts: true })` leaves out the updates that save a draft over a draft. A new document, a publish, a draft over a published document, a restored version, and a move into or out of the trash are still logged.

Two other changes are left out as well, because Payload gives its hooks the same arguments as for a draft save: an unpublish after draft saves, and the first draft of a global that was never saved. Keep the default when you need these entries.

## Boundaries

Payload creates its implicit default `users` collection after plugins run. Declare the auth collection explicitly to audit its auth and write events.

### Audit entries and transactions

With `afterCommitPlugin()` installed (`nexloadPreset()` installs it by default), `payload.document.created`, `payload.document.updated`, `payload.document.deleted` and `payload.global.updated` are written after the transaction commits. A write that rolls back produces no entry. Without the plugin, write hooks emit events before the commit, so a later rollback can leave an event for a change that did not persist. A request with no transaction writes its entry at once. Read and auth entries are always written at once.

## Migrate from `logOperation`

`logOperation` is deprecated. Remove per-collection hooks and register the plugin once:

```ts
// Before: hooks: { afterChange: [logOperation("afterChange")] }
import { auditPlugin } from "@nexload-sdk/payload-hooks";

const plugins = [auditPlugin()];
```

While you still use it: `logOperation("afterChange")` returns the saved document since version 4. Before, it returned the submitted data, and Payload used that as the document.

The preset also includes `auditPlugin` by default; do not register it twice. See [Payload Preset](/nexload-sdk/packages/payload-preset/).
