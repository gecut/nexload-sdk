---
"@nexload-sdk/seal": minor
---

Tell before a write whether a document will hold credentials, and end cached plaintext on time. Refuse the Payload field where drafts are on. This 0.x minor contains breaking changes.

| Break | Before | After |
| --- | --- | --- |
| `instanceof` a subclass of `SealError` | true for every `SealError` | true only for errors of that subclass; `instanceof SealError` and `isSealError` are unchanged |
| `sealedCredentialsField()` in a collection or global with `versions.drafts` | publishing a draft lost its credentials without an error, or kept those of another discriminator value with `hasCredentials: true` | every write fails with a 500 that names the collection |

Turn off `versions.drafts` where you spread `credentials.fields`; `versions` without drafts works. Changes in a draft that nobody published are only in the versions table. Without drafts, the document shows its published state, and one that was never published shows its first save. Go in this order:

1. Before the update, while drafts still work, list the pending drafts. Publish each one, or copy its values and enter them again after step 2:

   ```ts
   const pending = await payload.findVersions({
     collection: "providers",
     pagination: false,
     where: { and: [{ latest: { equals: true } }, { "version._status": { equals: "draft" } }] },
   });
   // `parent` is the ID of the document, `version` holds the values of the draft. For a global, use `findGlobalVersions`.
   ```

2. Update the package, turn drafts off and run a database migration. Documents that were never published are then read like all others:

   ```ts
   versions: { drafts: true, maxPerDoc: 10 }, // before
   versions: { maxPerDoc: 10 }, // after
   ```

3. Enter the credentials again in each document that was ever published from a draft, and in each one from step 1. Do not trust `hasCredentials: true` there: the credentials can be older than the draft.

New: `sealedCredentialsField()` also returns `willHoldCredentials({ data, operation, originalDoc })`, with the type `CredentialsChange`. A collection's `beforeChange` hook can refuse a state that needs credentials. Do not read `originalDoc.hasCredentials` for that: for a duplicate, Payload passes the source as `originalDoc`, and the copy holds no credentials.

```ts
beforeChange: [
  ({ data, operation, originalDoc }) => {
    if (data.isActive && !credentials.willHoldCredentials({ data, operation, originalDoc })) throw new APIError("Enter the credentials first.", 422, undefined, true);

    return data;
  },
],
```

Fixed:

- An opened value leaves the cache of `createOpener` at the end of `cacheTtlMs`, also when nobody calls `open` again. The timer does not keep the process alive.
- The admin component forgets the typed credentials when the form closes.

The admin entry is half as large: 52 kB instead of 105 kB, minified and gzipped, without React and `@payloadcms/ui`.
