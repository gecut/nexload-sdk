---
"@nexload-sdk/payload-schema": major
---

Report all invalid fields of a write together, through the `validate` of each compiled field. Payload adds the labels, translates its sentence and applies its own rules for drafts. Before, a `beforeValidate` hook threw at the first wrong field, without a label and in English.

```ts
// a write with a wrong code and a wrong amount, before
error.data.errors; // [{ path: "code", message: "…" }]
// after
error.data.errors; // [{ path: "code", label: "Code", message: "…" }, { path: "amount", label: "Amount", message: "…" }]
```

| | Before | After |
| --- | --- | --- |
| Where a wrong value is reported | the `beforeValidate` hook throws at the first wrong field | `validate` returns a text, and Payload reports all fields with labels |
| Error entries | one for each issue, with a path inside the value, such as `body.root.children` | one for each field; the message holds the first three issues, each with its path inside the value |
| `beforeValidate` and `beforeChange` hooks, of the collection and of later fields | see only checked values | can see a wrong value, as with native fields; the write is refused after them |
| A `beforeChange` hook, or a transform, that gives a value of another shape than the schema accepts, for example a hash in a field with `pattern` | stored on create | refused; the schema must accept the value that is stored |
| Drafts | a wrong value is refused | stored, unless `versions.drafts.validate` is on; publishing refuses it |
| Move to the trash | refused when a stored value breaks a rule | allowed |
| `validate` replaced on the compiled field | the canonical rule is checked apart from it | the rule still holds, but the field is reported alone |
| `admin.condition` on the field or on a container around it | refused in the hook | refused alone, not together with the other fields |

What to do:

- Remove code that wraps the hooks to add a label or a translation:

  ```ts
  // before
  const fields = payloadFields(orderEntity).all().map(addLabelToHookErrors);
  // after
  const fields = payloadFields(orderEntity).all();
  ```

- Set the words of the canonical messages once, with `z.config()` of Zod, for example `z.config(fa())` with `import { fa } from "zod/locales"`, or a `customError`. This also reaches the schemas of this package, except for the fixed English messages of `field.date()`: `Date is before minimum`, `Date is after maximum` and, for an invalid `Date` object, `Invalid date`. For a bound in your own words, use `schema` in place of `minimum` or `maximum`:

  ```ts
  // before: the wrapper translated "Date is before minimum"
  field.date({ minimum: "2026-01-01T00:00:00Z" });
  // after
  field.date({
    schema: (date) => date.refine((value) => value >= "2026-01-01T00:00:00.000Z", "تاریخ باید از ۲۰۲۶ به بعد باشد"),
  });
  ```

- Give your own rule to the factory, and it is reported with the other fields. A rule about the value alone goes into `schema`. It is then part of the derived schemas too, and Payload keeps its own checks:

  ```ts
  // before: works, but such a field is now reported alone
  const [code] = payloadFields(orderEntity).pick(["code"]);
  const fields = [{ ...code, validate: isFreeCode }];
  // after
  field.text({ pattern: /^\d{10}$/u, schema: (text) => text.refine((value) => value !== "0000000000", "Choose another code.") });
  ```

- A rule that needs the request, or a field without a `schema` option, takes `payload.validate`. It gets the normalized value, and also `null` or `undefined`. As before, and as in Payload, it replaces the check of Payload: a missing value of a `required` field is stored, and the `filterOptions` of a `select`, `relationship`, `upload` or `blocks` field are not asked. Call the function of Payload for the rest:

  ```ts
  import type { TextFieldSingleValidation } from "payload";
  import { text } from "payload/shared";

  const isFreeCode: TextFieldSingleValidation = (value, options) =>
    value === "0000000000" ? "Choose another code." : text(value, options);

  field.text({ required: true, payload: { validate: isFreeCode } });
  ```

- Code that reads drafts must accept unfinished values. Set `versions: { drafts: { validate: true } }` to refuse them as before.
- In a draft, a value that the column cannot hold is not refused at its path. A date that is no date fails in the database adapter without a 400, but Postgres stores a word that it knows, such as `tomorrow`, as that date. An unknown `select` value fails the same way on Postgres, and a text in a number field is stored as `null`. A native field does the same. `drafts.validate` refuses such a value at its path.

No column and no index changes, and no deploy order is needed.
