# @nexload-sdk/payload-preset

## 2.0.0

### Major Changes

- 0c0011f: Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

  Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

  | Range                                | Before                                                                         | After                                             |
  | ------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------- |
  | `payload`, `@payloadcms/*`           | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0`                                 |
  | `react`, `react-dom`                 | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`                                            | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
  | `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17`                                                                 | `>=16.4.5 <17.0.0`                                |
  | `zod`                                | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0`                    | `>=4.6.0 <5.0.0`                                  |
  | Node.js                              | `>=20.9.0`, or not stated                                                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           |

  Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

  **`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

  **`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

  **`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

  **`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

  ```ts
  import { DayPicker } from "react-day-picker/persian"; // before
  import { DayPicker } from "@daypicker/persian"; // after
  ```

  **Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

  ```ts
  // before
  await payload.update({
    collection,
    id,
    data: { price: { fa: 7, en: 8 } },
    locale: "all",
  });
  // after
  await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
  await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
  ```

  **`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

  **`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

  The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 19defa5: After-commit callbacks run only for data that the database kept, in every process that starts Payload, and they no longer have to hold up the save.

  |                                                          | Before                                                                                                          | After                                                                                         |
  | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
  | Logger                                                   | `afterCommitPlugin({ logger: { error } })`                                                                      | `logger` needs `error` and `warn`                                                             |
  | Plugin listed twice                                      | The `logger` of the last one was used                                                                           | The `logger` of the first one is used                                                         |
  | Installation                                             | In `onInit`. In a script with `disableOnInit`, and in the `onInit` of an earlier plugin, `runAfterCommit` threw | When Payload creates its database adapter                                                     |
  | Aborted Postgres transaction                             | Callbacks ran, although nothing was saved                                                                       | Dropped, with the warning `payload-hooks.after_commit.transaction_aborted`                    |
  | Bulk write in which a nested call fails                  | Callbacks ran for documents that were rolled back                                                               | Dropped; a later registration gives the warning `payload-hooks.after_commit.callback_dropped` |
  | Registration with the ID of a transaction that has ended | Never ran                                                                                                       | Runs on the next microtask                                                                    |
  | Versions 3 and 4 in one process                          | —                                                                                                               | They do not share an installation                                                             |

  **Update the packages together.** `payload-hooks`, `payload-revalidate`, `payload-preset` and `payment` must use the same major of `payload-hooks`. A copy of version 3 does not find the installation of version 4, so its `runAfterCommit` throws and its `isAfterCommitInstalled` returns `false`.

  **Logger.** Add `warn` to your own logger:

  ```ts
  afterCommitPlugin({ logger: { error: report } }); // before
  afterCommitPlugin({ logger: { error: report, warn: report } }); // after
  ```

  **Network requests in a callback.** The save waits for each callback, as before. Give a callback that sends a request the new option `background`:

  ```ts
  runAfterCommit(req, `tags:${id}`, () => sender.send(tags)); // before: the save waits for the request
  runAfterCommit(req, `tags:${id}`, () => sender.send(tags), {
    background: true,
  }); // after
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

- 19defa5: Audit entries say who made a change, to what, and in which state, and globals are audited too.

  |                                       | Before                                                                       | After                                                                                         |
  | ------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
  | `auditPlugin()` and `nexloadPreset()` | Logged collections only                                                      | Also log each update of a global as `payload.global.updated`. `globals: false` turns that off |
  | User in an entry                      | `userId`                                                                     | `userId` and `userCollection`, the slug of the auth collection                                |
  | Created and updated entries           | No status                                                                    | `status`, `"draft"` or `"published"`, when the collection has drafts                          |
  | Entries of reads                      | No user                                                                      | `userId` and `userCollection`                                                                 |
  | `logOperation("afterChange")`         | Returned the submitted data, which replaced the saved document in the result | Returns the saved document                                                                    |

  **Tests and log rules.** A test or rule that compares a whole entry needs the new fields:

  ```ts
  // before
  { event: "payload.document.updated", collection: "orders", operation: "update", id: 1, userId: 2 }
  // after
  { event: "payload.document.updated", collection: "orders", operation: "update", id: 1, userId: 2, userCollection: "admins", status: "published" }
  ```

  **Globals.** To log collections only, as version 3 did:

  ```ts
  auditPlugin(); // before
  auditPlugin({ globals: false }); // after
  nexloadPreset({ audit: { globals: false } }); // after, with the preset
  ```

  New options of `auditPlugin`:

  - `globals`: `"all"` by default, a list of slugs, or `false`. An unknown slug throws at config time.
  - `skipDrafts`: leaves out updates that save a draft over a draft, such as autosaves. `false` by default. It also leaves out an unpublish after draft saves and the first draft of a global that was never saved, because Payload gives its hooks the same arguments.

### Patch Changes

- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [4394120]
- Updated dependencies [0c0011f]
- Updated dependencies [0c0011f]
- Updated dependencies [1605be6]
- Updated dependencies [1605be6]
- Updated dependencies [8854f64]
- Updated dependencies [1605be6]
- Updated dependencies [1605be6]
- Updated dependencies [1605be6]
- Updated dependencies [19defa5]
- Updated dependencies [19defa5]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
  - @nexload-sdk/logger@6.0.0
  - @nexload-sdk/persian@2.0.0
  - @nexload-sdk/payload-hooks@4.0.0
  - @nexload-sdk/payload-fields@5.0.0

## 1.2.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/logger@5.1.0
  - @nexload-sdk/payload-fields@4.2.0
  - @nexload-sdk/payload-hooks@3.2.0
  - @nexload-sdk/persian@1.2.0

## 1.1.0

### Minor Changes

- cf6a925: `nexloadPreset()` now installs `afterCommitPlugin()` by default, so revalidation batches are sent exactly on commit and audit entries are written after commit. Pass `afterCommit: false` to opt out. The package now declares `@payloadcms/ui`, `react` and `react-dom` as peer dependencies, which `payloadFieldsPlugin` already needed.

  With the default preset, audit entries for document changes and deletes are now written after the transaction commits, so they appear after the operation's other log lines. An entry is not written if the process stops between the commit and the callback. Pass `afterCommit: false` to restore immediate writes.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [9349709]
- Updated dependencies [92e8c29]
- Updated dependencies [19bc082]
- Updated dependencies [58274e5]
- Updated dependencies [4eae452]
- Updated dependencies [e3aa140]
- Updated dependencies [19bc082]
  - @nexload-sdk/logger@5.0.1
  - @nexload-sdk/payload-fields@4.1.0
  - @nexload-sdk/payload-hooks@3.1.0
  - @nexload-sdk/persian@1.1.0

## 1.0.0

### Major Changes

- 632d5ef: Add Persian Payload defaults, the logger bridge, and the composed preset.

### Patch Changes

- Updated dependencies [47587b0]
- Updated dependencies [2ca2919]
- Updated dependencies [0bc8bcd]
- Updated dependencies [0bc8bcd]
- Updated dependencies [6875785]
- Updated dependencies [a8cae4a]
- Updated dependencies [caf9e51]
- Updated dependencies [33a918a]
- Updated dependencies [f4c1346]
  - @nexload-sdk/logger@5.0.0
  - @nexload-sdk/payload-hooks@3.0.0
  - @nexload-sdk/payload-fields@4.0.0
  - @nexload-sdk/persian@1.0.0
