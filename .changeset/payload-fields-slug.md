---
"@nexload-sdk/payload-fields": major
---

Never store an empty slug, and find a free slug with one query.

| | Before | After |
| --- | --- | --- |
| A title without a letter or a digit, such as `"!!!"`, on a create | `""` stored, and the second such document is refused | `null` |
| The same title on an update | `""` stored | the stored slug stays |
| A cleared slug | `""` | `null` |
| The 51st equal slug | the save fails | a random suffix, such as `-3f9c1a7e` |
| A slug that a document in the trash has | the save fails | the next number |
| A taken slug when an `afterRead` hook changes the slug that is read | a number | a random suffix |
| A `generator` that gives no slug | an empty slug | `500` with a log record, and a message in the Admin |
| A query for each update | always, and up to 50 for a new slug | none when the slug stays, else one |
| Length of `schemaFields.ltrText` | code points: `"👍"` counts 1 | UTF-16 units, as in Payload: `"👍"` counts 2 |

What to do:

- Look for `null` too. An old row keeps its `""` until its next save:

  ```ts
  // before
  where: { slug: { equals: "" } }
  // after
  where: { or: [{ slug: { equals: null } }, { slug: { equals: "" } }] }
  ```

- Remove hooks that turn an empty slug into `null`. On MongoDB, test two documents without a slug: its unique index can count `null` as a value.
- Run a create again when it is refused at the slug: two creates at the same moment can still choose the same one, and the unique index refuses the second.
- Raise `maxLength` of `schemaFields.ltrText` where people write emoji up to the limit. The schema now also uses `minLength` and `maxLength` of its `overrides`.
- Rebuild the stored keys of `searchKeyField`, because `@nexload-sdk/persian` builds other keys now. Do it after every service runs the new version. The README has one statement for PostgreSQL that saves no document. Do not use `payload.update` for a published document that has a newer draft: it would lose its publication.

A draft whose slug another document took in the meantime now gets a suffix when it is published.

`./schema` imports Zod as a namespace. A browser bundle of it goes from 502,983 to 147,689 bytes (esbuild, minified).
