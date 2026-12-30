---
"@nexload-sdk/payload-fields": major
---

Store a localized Iranian text field in its canonical form with `locale: "all"` too, and leave a unique one out of a duplicate.

| | Before | After |
| --- | --- | --- |
| `create({ locale: "all", data: { mobile: { fa: "+98 912 345 6789" } } })` with a localized field | the text of the client stored | `09123456789` stored |
| A duplicate of a document with a unique mobile, landline, national code, legal ID, postal code, card or Sheba | refused as an invalid number, or stored as `09123456789 - Copy` in a draft | the field is empty |
| The same, when the field is also required | refused as an invalid number | refused with "This field is required." |
| `z.input` of a `schemaFields` field, Iranian text or not | `unknown` | typed like the value |

What to do:

- Send a new value with the duplicate of a document that has a required unique Iranian text field: `payload.duplicate({ collection, id, data: { mobile } })`. Without one it is refused with "This field is required.".
- Set `overrides: { hooks: { beforeDuplicate: [...] } }` where a copy needs another value. A hook that you set there works as before.
- Look for drafts that hold a number with " - Copy" at its end.
- Write one locale at a time when the container is localized and not the field, such as `{ type: "group", localized: true }` or a named tab. Payload runs no hook for each locale in it, so `locale: "all"` still stores the text of the client there.

- Fix the new type errors where a form or a typed client passes a value of the wrong type to a schema built with `schemaFields`. Such a value was already refused at run time.

A unique `ltrTextField` still gets " - Copy" from Payload.
