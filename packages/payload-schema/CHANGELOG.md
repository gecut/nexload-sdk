# Changelog

## 4.0.0

### Major Changes

- 0c0011f: Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

  Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

  | Range                                | Before                                                                         | After                                             |
  | ------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------- |
  | `payload`, `@payloadcms/*`           | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0`                                 |
  | `react`, `react-dom`                 | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`                                            | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
  | `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17`                                                                 | `>=16.4.5 <17.0.0`                                |
  | `zod`                                | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0`                    | `>=4.6.0 <5.0.0`                                  |
  | Node.js                              | `>=20.9.0`, or not stated                                                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           |

  Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

  **`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

  **`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

  **`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

  **`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

  ```ts
  import { DayPicker } from "react-day-picker/persian"; // before
  import { DayPicker } from "@daypicker/persian"; // after
  ```

  **Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

  ```ts
  // before
  await payload.update({
    collection,
    id,
    data: { price: { fa: 7, en: 8 } },
    locale: "all",
  });
  // after
  await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
  await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
  ```

  **`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

  **`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

  The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 7dc5ddf: Correct empty values, slugs, row bounds, text length and the types of nested relationships. Accept entities and fields of a second installed copy.

  |                                                                                         | Before                                                                          | After                                                                                                                 |
  | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
  | An optional text, textarea, slug or date that somebody empties                          | `""` stored, or refused by a pattern or a length; a date ends in a `RangeError` | `null` stored; a stored `""` becomes `null` with the next write of the document                                       |
  | A slug that normalizes to an empty text, such as `"---"`                                | parses to `""`                                                                  | refused by the schema; stored as `null` in an optional field; a static default such as `""` fails in `defineEntity`   |
  | `minRows` and `maxRows`                                                                 | not in a schema from `entity.schema()`                                          | in it; a static default outside the bounds fails in `defineEntity`                                                    |
  | An optional `array` or `blocks` with `minRows` and no rows                              | refused                                                                         | accepted, as in Payload                                                                                               |
  | Length of a text                                                                        | code points: `"👍"` counts 1                                                    | UTF-16 units, as in Payload: `"👍"` counts 2                                                                          |
  | A datetime without seconds, such as `2026-01-01T10:00Z` or `2026-01-01T10:00+03:30`     | accepted with Zod 4.4 and earlier                                               | refused: Zod 4.5 and later need the seconds. As `minimum`, `maximum` or `defaultValue` it fails when the module loads |
  | Class of the schema of a text with a rule or a normalization                            | `ZodPipe`                                                                       | `ZodString`                                                                                                           |
  | A relationship in a `group`, `array` or `blocks`, with `relationshipIdSchema`           | typed `string \| number`                                                        | typed as the output of `relationshipIdSchema`                                                                         |
  | `z.input` of a text, number, boolean, date, select or relationship                      | `unknown`                                                                       | typed like the value; a relationship like the input of its ID schema                                                  |
  | Fields of an entity with `relationshipIdSchema`, used in a second entity that sets none | its relationships accept every string or number                                 | they keep the ID schema of the first entity; set `relationshipIdSchema` on the second one to replace it               |
  | `payload.blockReferences` in `field.blocks()`                                           | Payload fails in `buildConfig`                                                  | `RESERVED_PAYLOAD_OPTION` in `defineEntity`                                                                           |
  | Entities and fields of version 3                                                        | –                                                                               | not accepted by version 4: `payloadFields()` throws `INVALID_ENTITY`, `defineEntity()` a `TypeError`                  |

  What to do:

  - A query that looks for an emptied text must look for `null` too:

    ```ts
    // before
    where: {
      subtitle: {
        equals: "";
      }
    }
    // after, while old rows can still hold ""
    where: {
      or: [{ subtitle: { equals: "" } }, { subtitle: { equals: null } }];
    }
    ```

  - Remove an empty static default:

    ```ts
    field.slug({ defaultValue: "" }); // before
    field.slug(); // after
    ```

  - Set `required: true` on an `array` or `blocks` field that must have rows:

    ```ts
    field.array({ minRows: 1, fields }); // before: [] is refused
    field.array({ minRows: 1, required: true, fields }); // after: [] is refused
    ```

  - Send the seconds of a datetime. An `<input type="datetime-local">` leaves them out, and it is `""` when it is empty:

    ```ts
    const publishedAt = `${input.value}+03:30`; // before: "2026-01-01T10:00+03:30"
    // after: "2026-01-01T06:30:00.000Z", or null for an empty input
    const publishedAt = input.value
      ? new Date(`${input.value}+03:30`).toISOString()
      : null;
    ```

  - Raise `maxLength` where people write emoji up to the limit.
  - Fix the new type errors of nested relationship IDs. Before, such a number compiled and failed at run time:

    ```ts
    const order = defineEntity({
      name: "Order",
      relationshipIdSchema: z.uuid(),
      fields: {
        buyer: field.group({
          fields: {
            user: field.relationship({ relationTo: "users", required: true }),
          },
        }),
      },
    });
    type Buyer = z.infer<typeof order.fields.buyer.schema>;

    const before: Buyer = { user: 7 }; // compiled in version 3, a type error now
    const after: Buyer = { user: "4b1c3a52-7f0e-4c55-9d0e-0a6f4f6a2f11" };
    ```

  - Fix the new type errors where a form or a typed client gives a derived schema a value of the wrong type. Before, it compiled and failed at run time:

    ```ts
    const post = defineEntity({
      name: "Post",
      fields: { slug: field.slug({ required: true }) },
    });
    const operations = defineCMSOperations({
      posts: {
        get: operation({
          input: z.object({ slug: post.fields.slug.schema }),
          output: z.object({}),
        }),
      },
    });

    client.posts.get({ slug: 123 }); // compiled in version 3, a type error now
    ```

  - Extend the rows of an `array` in a schema for stored documents. This is not new: Payload adds an `id` to each row, and the row schema refuses it.

    ```ts
    const storedRows = z.array(
      order.fields.rows.schema.element.extend({ id: z.string().optional() }),
    );
    ```

    Each nested array, also one inside a group or a block, needs the same extension, and the schema around it is rebuilt with it. The guide has an example.

  - Use `field.native({ payload: { type: "blocks", blockReferences: ["hero"], blocks: [] } })` for shared blocks.
  - Update every package of a workspace that defines or compiles entities together.

  Fixed: a date schema threw a `RangeError` for a text that is no date, and now gives an issue. Frozen `payload` options no longer make the properties of the compiled field read-only.

  New:

  - `inspect().fields.<name>.blocks` holds the fields of each block, by block slug.
  - The types `RelationshipFieldDefinition`, `GroupFieldDefinition`, `ArrayFieldDefinition`, `BlocksFieldDefinition` and `ZodObjectForPickedFields` are exported, so a project that writes declarations can export an entity with these fields.
  - A workspace can install two copies of version 4. `payloadFields()`, `defineEntity()`, `isPayloadSchemaError()` and `instanceof PayloadSchemaError` accept the objects of both.

  A tighter rule still refuses every later update of a document whose stored value breaks it, as with a native field. Write a data migration before you tighten a rule. A `schema` transform must be idempotent, because Payload sends the stored value through the hooks with every update.

- 7dc5ddf: Report all invalid fields of a write together, through the `validate` of each compiled field. Payload adds the labels, translates its sentence and applies its own rules for drafts. Before, a `beforeValidate` hook threw at the first wrong field, without a label and in English.

  ```ts
  // a write with a wrong code and a wrong amount, before
  error.data.errors; // [{ path: "code", message: "…" }]
  // after
  error.data.errors; // [{ path: "code", label: "Code", message: "…" }, { path: "amount", label: "Amount", message: "…" }]
  ```

  |                                                                                                                                                  | Before                                                                         | After                                                                                             |
  | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
  | Where a wrong value is reported                                                                                                                  | the `beforeValidate` hook throws at the first wrong field                      | `validate` returns a text, and Payload reports all fields with labels                             |
  | Error entries                                                                                                                                    | one for each issue, with a path inside the value, such as `body.root.children` | one for each field; the message holds the first three issues, each with its path inside the value |
  | `beforeValidate` and `beforeChange` hooks, of the collection and of later fields                                                                 | see only checked values                                                        | can see a wrong value, as with native fields; the write is refused after them                     |
  | A `beforeChange` hook, or a transform, that gives a value of another shape than the schema accepts, for example a hash in a field with `pattern` | stored on create                                                               | refused; the schema must accept the value that is stored                                          |
  | Drafts                                                                                                                                           | a wrong value is refused                                                       | stored, unless `versions.drafts.validate` is on; publishing refuses it                            |
  | Move to the trash                                                                                                                                | refused when a stored value breaks a rule                                      | allowed                                                                                           |
  | `validate` replaced on the compiled field                                                                                                        | the canonical rule is checked apart from it                                    | the rule still holds, but the field is reported alone                                             |
  | `admin.condition` on the field or on a container around it                                                                                       | refused in the hook                                                            | refused alone, not together with the other fields                                                 |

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
      schema: (date) =>
        date.refine(
          (value) => value >= "2026-01-01T00:00:00.000Z",
          "تاریخ باید از ۲۰۲۶ به بعد باشد",
        ),
    });
    ```

  - Give your own rule to the factory, and it is reported with the other fields. A rule about the value alone goes into `schema`. It is then part of the derived schemas too, and Payload keeps its own checks:

    ```ts
    // before: works, but such a field is now reported alone
    const [code] = payloadFields(orderEntity).pick(["code"]);
    const fields = [{ ...code, validate: isFreeCode }];
    // after
    field.text({
      pattern: /^\d{10}$/u,
      schema: (text) =>
        text.refine((value) => value !== "0000000000", "Choose another code."),
    });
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

- 7dc5ddf: Import Zod as a namespace, and no longer pass it into `schema()`. A browser bundle now holds only the parts of Zod that it uses.

  The root entry in a browser bundle (esbuild, minified, Zod 4.6.7):

  |                                 | Before        | After         |
  | ------------------------------- | ------------- | ------------- |
  | Size                            | 474,134 bytes | 119,667 bytes |
  | With gzip                       | 98,204 bytes  | 34,235 bytes  |
  | Messages of the other languages | 263,831 bytes | 2,688 bytes   |

  ```ts
  // before
  import { productEntity } from "./product.entity";

  export const cardSchema = productEntity.schema(({ fields, z }) =>
    z.object({ title: fields.title, slug: fields.slug }),
  );
  ```

  ```ts
  // after
  import * as z from "zod";
  import { productEntity } from "./product.entity";

  export const cardSchema = productEntity.schema(({ fields }) =>
    z.object({ title: fields.title, slug: fields.slug }),
  );
  ```

  The application decides about its own bundle: one `import { z } from "zod"` in a file that the browser loads brings all of Zod back.

  How to change a project:

  1. Find the uses: `rg -nU "\.schema\(\s*\(\{[^}]*\bz\b" --type ts`.
  2. Remove `z`, or `z: name`, from the parameter.
  3. Add `import * as z from "zod"` when the file has no value import of Zod. An `import type` is not enough. With `z: name`, also rename `name` to `z` in the factory.
  4. Change `import { z } from "zod"` to `import * as z from "zod"` in every file that a browser bundle reaches.
  5. Run the type check. It reports a `z` that is left, also one that is read as `context.z`.

## 3.1.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.

## 3.0.0

### Major Changes

- 0f84db8: ### Breaking Changes
  - `entity.payload.*` replaced by `payloadFields(entity).*` imported from `@nexload-sdk/payload-schema/payload` (root entry is now browser-safe).
  - Zod peer dependency floor raised to `>=4.1.0 <5.0.0`.
  - `null` passes through canonical validation hooks unchanged for all fields (empty optional fields clear cleanly; required fields fail Payload's "This field is required." check).
  - `Date` instances are accepted by the date hook and normalized to ISO 8601 strings.
  - Built-in normalizations use `.overwrite()` instead of `.transform()`, making derived schemas codec-safe for `z.encode`.

  ### New
  - `field.blocks()`: Discriminated polymorphic block containers with per-block schemas and child validation hooks.
  - `pick(..., { optional: "auto" })`: Automatically marks fields without `required: true` as optional in derived schemas while preserving explicit required overrides.
  - `Date` accepted by the date hook: Runtime date hook accepts JavaScript `Date` instances and normalizes valid dates to ISO strings.

  For detailed migration instructions and examples, see the [Migrating to 3.0](https://gecut.github.io/nexload-sdk/packages/payload-schema/guides/) guide.

## 2.0.0

### Major Changes

- 783e1e4: publish

## 1.1.1

### Patch Changes

- abe627e: publish

## 1.1.0

### Minor Changes

- df4443b: republish

## 1.0.0

### Major Changes

- 53f8c3f: Add the initial stable Payload Schema package for canonical Payload fields and reusable Zod contracts.
- Add the initial stable Payload Schema package for canonical Payload fields and reusable Zod contracts.

## Unreleased

- Initial independent ESM package with canonical field factories, Payload compilation, Zod schema derivation, structured errors, inspection, and native field support.
