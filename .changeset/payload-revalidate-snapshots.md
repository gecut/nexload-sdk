---
"@nexload-sdk/payload-revalidate": major
---

The hooks find the right public document after drafts, restores and renames, and a save fails loudly when they cannot.

| | Before | After |
| --- | --- | --- |
| A read of the hook fails in a transaction | Logged, and the save reported success although it was lost | The save fails with the original error |
| Draft save of an unpublished document | Sent its old targets each time | Sends nothing |
| Published version after a restore | Could be the wrong one | The one that went live last |
| Restored version of a collection | Rules got localized fields as an object of all locales | Rules get the request locale (top-level fields) |
| Restored version of a global | Sent nothing | Sends the targets of the document |
| Own `isPublic` that accepts a draft | The slug of the last public version was not sent | It is sent |
| Request after the hook | Locale, fallback locale, context and depth could be changed | Unchanged |
| `createTestRevalidator().calls` | `{ tags, paths }` | Also `expire` after a removal or a rename |

**Tests** that compare a whole batch need the new field:

```ts
assert.deepEqual(calls, [{ tags: ["product:12"], paths: [] }]); // before, after a delete
assert.deepEqual(calls, [{ tags: ["product:12"], paths: [], expire: ["product:12"] }]); // after
```

**Callers that save with `select`** give the hook only the selected fields. Put `_status`, `deletedAt`, `updatedAt`, `slug` and the fields that your rules read in `forceSelect` of the collection. The new warning `revalidate.document.stripped` names a missing `_status` or `slug`.

The new warning `revalidate.version.pruned` says that the version history is full and has no older published version, so old tags can be missing. Set `maxPerDoc` well above the number of drafts that you save between two publishes.

An autosave costs fewer and smaller reads: the hook reads only the status and time of the main row.
