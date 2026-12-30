---
"@nexload-sdk/payload-fields": major
---

Never store an empty slug, find a free slug with one query, and keep the slug of every locale free.

| | Before | After |
| --- | --- | --- |
| A title without a letter or a digit, such as `"!!!"`, on a create | `""` stored, and the second such document is refused | `null` |
| The same title on an update | `""` stored | the stored slug stays |
| A cleared slug | `""` | `null` |
| The 51st equal slug | the save fails | a random suffix, such as `-3f9c1a7e` |
| A slug that a document in the trash has | the save fails | the next number |
| A taken slug when an `afterRead` hook changes the slug that is read | a number | a random suffix |
| Drafts with one title from `drafts.autosave` that are published together from the list | all of them stay drafts | each gets its number |
| A publication in one locale when another document has the slug of another locale | refused at `slug`, without the name of the locale | the other locale gets the next number |
| A duplicate of a document with a localized slug | `Novel - Copy` in the other locales, and the second duplicate is refused | `Novel-2`, `Novel-3` |
| A create or update with `locale: "all"` and localized fields | `null`, or the slug as it was typed; a search key becomes `""` | each locale is stored like a save of its own |
| `regenerateOnSourceChange: false`, and the title comes after the first save or in another locale | no slug | a slug from that title |
| A `generator` that gives no slug | an empty slug | `500` with a log record, and a message in the Admin |
| A query for each update | always, and up to 50 for a new slug | none when the slug stays, else one, and one for each other locale that a publication or a duplicate stores |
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
- Run a save again when it is refused at the slug: two requests at the same moment can still choose the same one, and the unique index refuses the second.
- Use a function for `regenerateOnSourceChange` together with `drafts.autosave`, such as `(storedDocument) => !storedDocument.publishedAt`. With `false` the first title that an autosave sends, maybe half of it, now gives the slug for good. Before, such a document had none.
- Save the documents again that a write with `locale: "all"` left without a slug or a search key, but no published document that has a newer draft:

  ```ts
  await payload.update({ collection: "books", id, data: {}, locale: "all" });
  ```
- Write one locale at a time when the container is localized and not the field, such as `{ type: "group", localized: true }` or a named tab. Payload runs no hook for each locale in it, so `locale: "all"` still leaves the slug and the search key `null` there.
- Raise `maxLength` of `schemaFields.ltrText` where people write emoji up to the limit. The schema now also uses `minLength` and `maxLength` of its `overrides`.
- Rebuild the stored keys of `searchKeyField`, because `@nexload-sdk/persian` builds other keys now. Do it after every service runs the new version. The README has one statement for PostgreSQL that saves no document. Do not use `payload.update` for a published document that has a newer draft: it would lose its publication.

A draft whose slug another document took in the meantime now gets a suffix when it is published.

`./schema` imports Zod as a namespace. A browser bundle of it goes from 502,983 to 147,689 bytes (esbuild, minified).
