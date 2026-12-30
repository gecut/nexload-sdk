# Synchronization contract

## Factory shape

`slugField(options?)` returns readonly `[TextField, CheckboxField]`. Use:

```ts
fields: [
  { name: "title", type: "text" },
  ...slugField({ source: "title" }),
]
```

Defaults: slug name `slug`, lock name `${name}Lock`, source `title`, regeneration enabled, slug index true, lock default true/hidden, and sidebar positions.

Slug localization is enabled only by `overrides.slug.localized === true`. Lock localization is forced to match and mismatch throws. It is not inferred from the source field.

## Hook transitions

Lock is active unless the resolved lock value is exactly false. The lock of the incoming data counts first. An update without it, such as a partial update through the API, uses the lock of the stored document or row; without that one too, the lock is active. A create never looks at a stored lock, because on a duplicate the stored document is the source of the copy.

- create + locked + non-empty string source: return normalized source;
- update + locked + no stored slug + non-empty string source: return normalized source, also when the source did not change;
- update + locked + source changed + non-empty + the follow rule says yes: regenerate;
- update + locked otherwise: preserve previous slug;
- source changed to empty string or null: preserve previous slug;
- the follow rule says no: preserve previous locked slug on source edits;
- a source without a letter or a digit (`"!!!"`): a create gives `null`, or the slug that the save holds; a locked update keeps the previous slug;
- unlocked + string manual value: normalize the manual value, and `null` when nothing is left;
- unlocked + non-string: return unchanged.

To set a slug through the API while the stored lock is on, send the lock as `false` in the same save. Without it the save succeeds and keeps the previous slug.

The follow rule is `regenerateOnSourceChange` (type `SlugFollowRule`, default `true`): a boolean, or a function of the stored document. The function gets the whole document as it was before the save (the latest draft), not the incoming data, and must return its answer synchronously. It is asked only on an update with an active lock, a stored slug and a changed, non-empty source. A document or a locale without a slug always builds one. With `drafts.autosave` use a function, not `false`: an autosave can send half a title, and with `false` the slug of that first title stays.

Dot-path source lookup works on `data` and `originalDoc`. Explicitly present null/undefined is a clear, not fallback to the old source.

With `locale: "all"` every locale runs through these rules with its own source, slug and lock. A slug that is not localized comes from the default locale, or else from the first locale that gives one. This needs a localized slug field. In a localized group or named tab Payload runs no field hook for each locale, and the slug stays `null` without an error: write one locale at a time there.

Consumer `beforeValidate` hooks run first; package synchronization/normalization is appended last. Do not replace hooks after factory creation.

## Normalization

`formatSlug` performs NFKC, Persian/Arabic digit to ASCII conversion, Arabic yeh/kaf normalization, diacritic removal, whitespace/underscore to hyphen, punctuation/emoji removal, and repeated/edge hyphen collapse. Unicode letters/numbers remain.

`formatSlug` can give `""`; the field then stores `null`. It does not lowercase Latin or enforce reserved words.

## Uniqueness

Only a top-level slug with `unique: true` (the default) looks for other documents, in the locale of the slug. One query reads the slug and its numbers `-2` to `-50`, in the trash too. The first free one wins; without one the slug gets a random suffix of eight characters. An `afterRead` hook that changes the slug hides the taken numbers, so any taken slug then gets the random suffix.

| Save | Query |
| --- | --- |
| create, duplicate | one for each locale that has a slug |
| update with the same slug | none |
| update with another slug | one |
| publication of a draft, and any other save that writes a draft into the document | one for each locale that has a slug, because the slug of a draft stands only in the versions |
| draft save through REST or the Admin (`?draft=true`) with the same slug | none |
| draft save through the Local API or GraphQL with the same slug, also from a hook in the draft request of another document | one |

The other locales are settled in a `beforeChange` hook, which replaces the slugs in `siblingDocWithLocales`. A duplicate builds each slug from the source of its locale. In a group or a row it gets a random suffix, because nobody looks that slug up. A `beforeDuplicate` hook in `overrides.slug` replaces this.

A slug that one save has chosen is taken for the other saves of its transaction, or of its request without a transaction, until the document is stored. So the documents of a bulk update get different slugs. The document itself keeps its slug in the later saves of that transaction, also when a hook of the collection returns a copy of `data` or saves the document again. A slug that it gives up is free at once.

Two cases hold a slug until the transaction or the request ends: a save that fails, and a copy without a slug in the locale of the request, for its slugs in the other locales.

Two requests at the same moment can still collide. The unique index refuses the second with a `ValidationError` at the slug. A field hook cannot run the insert again, so the caller does.

A stored `""` of an older version becomes `null` with the next save. Until then ask for both: `{ or: [{ slug: { equals: null } }, { slug: { equals: "" } }] }`.

The tests run on SQLite and PostgreSQL, where a unique index accepts many `null`. MongoDB can count `null` as a value, so test two documents without a slug there, or make the slug required.

## Admin control

The field starts closed, whatever lock is stored: the slug as text (`slug-field-component__text`, `—` when empty, in `slug-field-component__control`) and one button. The first click only opens the input, and for 500 ms after it the button does nothing, so a double click cannot change the slug. After that the button builds the slug from the source, with `formatSlug` in the browser or with the registered `generator`. While the source gives no slug (empty, or without a letter or digit), the button that builds it is switched off; the button that opens the input is not.

Typing and building set the lock to false, and it stays false. With an active lock and an unchanged source the server would return the stored slug, and the new one would be lost.

An autosave does not disable the form, so its answer can arrive after the change and bring the active lock back: Payload keeps only the field that changed last. While the form still shows the chosen slug and marks it as changed (`isModified`), the component takes the lock off again. It leaves the lock alone in a read-only form, and after Payload fills the form again, for example with the published version, even if that version has the same slug. If somebody edits another field before that answer arrives, Payload also puts the sent slug back in the form, as it does for every field; the slug must then be changed again.

A failed generator shows its message in `slug-field-component__error` below the button until the next edit or try. The request ends when the field goes away, gets locked or moves to another row; after a move the message says so, and the button works again. A lock also takes the message away.

`labels: { change?: { fa, en }, generate?: { fa, en } }` names the two actions. Only `labels`, `source`, `lockName` and the generator key reach client props; the follow rule stays on the server.

## Nested Admin caveat

The lock path is sibling-relative to the slug field. The Admin button reads its source with `getDataByPath(source)` as supplied, which is not automatically parent-relative. Test nested collection/group/array paths in the real form.
