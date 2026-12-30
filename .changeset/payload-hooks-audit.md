---
"@nexload-sdk/payload-hooks": major
"@nexload-sdk/payload-preset": major
---

Audit entries say who made a change, to what, and in which state, and globals are audited too.

| | Before | After |
| --- | --- | --- |
| `auditPlugin()` and `nexloadPreset()` | Logged collections only | Also log each update of a global as `payload.global.updated`. `globals: false` turns that off |
| User in an entry | `userId` | `userId` and `userCollection`, the slug of the auth collection |
| Created and updated entries | No status | `status`, `"draft"` or `"published"`, when the collection has drafts |
| Entries of reads | No user | `userId` and `userCollection` |
| `logOperation("afterChange")` | Returned the submitted data, which replaced the saved document in the result | Returns the saved document |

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
