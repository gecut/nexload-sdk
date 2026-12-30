# Test matrix

## Factory/configuration

- tuple contains text slug and checkbox lock with defaults;
- custom names/source/regeneration metadata;
- tuple is spread in a representative collection;
- localized slug forces localized lock;
- mismatched lock localization throws;
- protected name/type/Admin component paths remain authoritative;
- consumer hooks run before final package hook.

## Synchronization

- locked create from non-empty source;
- locked update regenerates only on source change;
- unchanged source preserves prior slug;
- `regenerateOnSourceChange: false` preserves prior slug, and builds a missing one;
- a follow rule gets the stored document, also when this save sets the field that the rule reads;
- a follow rule is not asked on create, without the lock, or with an unchanged or cleared source;
- a document that saved itself before it had a source gets its slug with the source;
- empty-string, null, and explicit undefined clearing preserve exact custom prior slug;
- unlocked manual string normalizes;
- an update without the lock uses the stored lock: a new source keeps an unlocked slug, and a new slug is stored;
- a create does not use the lock of the document it copies;
- a title without letters: `null` on a create, the stored slug on an update, and two such documents can exist;
- a taken slug, also of a document in the trash, gets the next number, and the 51st one a random suffix;
- an update that keeps its slug runs no query; the publication of a draft whose slug was taken since gets a suffix;
- a bulk publication of drafts with one title, also with one title in another locale;
- a publication in one locale when another document has the slug of the other locale;
- two duplicates of a document with two locales, and a duplicate of a slug in a group;
- a create and a publication in one transaction, with a collection hook that returns a copy of `data`, and one that saves the document again;
- parallel creates in one transaction, with one slug field and with two, also when a hook of another field is slow;
- a create and a partial update with `locale: "all"`, with a localized slug and with one slug for all locales;
- dot-path source reads data/originalDoc correctly;
- nested Admin source and sibling lock paths match the intended form.

## Normalization

Cover Persian/Arabic letter variants, Persian/Arabic digits, diacritics, Unicode letters, whitespace/underscore, punctuation/emoji, repeated/edge hyphens, empty result, and Latin-case policy (currently preserved).

## Generator endpoint

- existing endpoints retained and collision reviewed;
- 401 unauthenticated before access callback;
- 403 false access;
- invalid JSON, null, primitive, missing/invalid fields => 400;
- inherited and unknown generator keys => 404;
- currentSlug/sourceValue/request context forwarded;
- success always final-normalized;
- callback throw, non-string output and a result without a letter or a digit => structured 500;
- access callback rejection behavior explicitly covered if changed.

## Admin

Test the closed text, the one button and its labels, that opening changes neither value nor lock, that typing and building set the value and take the sibling lock off, an empty source (only the build button is switched off, and typing the source switches it on), a double click on the closed field, an autosave answer that arrives after the change (with Payload's own `fieldReducer`), a saving form, error/description/required display, request URL/body, busy reset, non-2xx/malformed response feedback, read-only behavior, localization, and nested field paths. Add one real Payload Admin browser smoke after component tests.
