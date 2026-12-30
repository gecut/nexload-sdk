---
"@nexload-sdk/seal": minor
---

Tell before a write whether a document will hold credentials, and end cached plaintext on time. Refuse the Payload field where drafts are on. This 0.x minor contains breaking changes.

| Break | Before | After |
| --- | --- | --- |
| `instanceof` a subclass of `SealError` | true for every `SealError` | true only for errors of that subclass; `instanceof SealError` and `isSealError` are unchanged |
| `sealedCredentialsField()` in a collection or global with `versions.drafts` | publishing a draft lost its credentials without an error, or kept those of another discriminator value with `hasCredentials: true` | every write fails with a 500 that names the collection |

Turn off `versions.drafts` where you spread `credentials.fields`; `versions` without drafts works. This needs a database migration, and documents that were never published are then read like all others. Enter the credentials again in each document that was published from a draft:

```ts
versions: { drafts: true, maxPerDoc: 10 }, // before
versions: { maxPerDoc: 10 }, // after
```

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
