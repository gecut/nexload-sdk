# Production Guides & Recipes

Exhaustive field modeling catalog, static vs dynamic defaults, polymorphic relationships, advanced schema derivation, collection layout integration, write validation, troubleshooting, and the 4.0 and 3.0 migrations.

**Topic:** guides
**Package:** `@nexload-sdk/payload-schema` v4.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-schema/guides/
## The Complete 15-Field Factory Catalog

`@nexload-sdk/payload-schema` provides 15 specialized factories under the `field` namespace. Every factory configures both the Payload field definition and the corresponding Zod schema.

```ts
import { defineEntity, field } from "@nexload-sdk/payload-schema";
import * as z from "zod";

export const catalogEntity = defineEntity({
  name: "CatalogItem",
  fields: {
    // 1. Text: Trimming, case conversion, length constraints, regex pattern
    title: field.text({
      required: true,
      trim: true,
      minLength: 3,
      maxLength: 120,
    }),

    // 2. Slug: Automatic Unicode NFKC normalization and URL hyphen-casing
    slug: field.slug({
      required: true,
      minLength: 3,
      maxLength: 140,
    }),

    // 3. Textarea: Multiline text with max length
    summary: field.textarea({
      required: true,
      trim: true,
      maxLength: 1000,
    }),

    // 4. Number: Integer, safe integer checks, min/max range, step multiples
    stock: field.number({
      integer: true,
      safe: true,
      minimum: 0,
      defaultValue: 0,
    }),

    // 5. Money: Minor-unit integer (cents/rials) with explicit currency metadata
    price: field.money({
      currency: "USD",
      minimum: 0,
      required: true,
    }),

    // 6. Boolean: Checkbox field
    isActive: field.boolean({
      defaultValue: true,
    }),

    // 7. Date: ISO datetime with seconds and timezone, with min/max bounds (hook accepts JS Date)
    publishedAt: field.date({
      minimum: "2024-01-01T00:00:00.000Z",
      nullable: true,
    }),

    // 8. Select: Single or multi-choice enums with custom admin labels
    tier: field.select({
      values: ["standard", "premium", "enterprise"] as const,
      labels: { enterprise: "Enterprise SLA" },
      defaultValue: "standard",
    }),
    badges: field.select({
      hasMany: true,
      values: ["new", "sale", "featured"] as const,
    }),

    // 9. Relationship: Single or polymorphic relationships
    category: field.relationship({
      relationTo: "categories",
      required: true,
    }),
    authorOrTeam: field.relationship({
      relationTo: ["authors", "teams"] as const,
      hasMany: false,
      idSchema: z.string().uuid(),
    }),

    // 10. Upload: Media asset relationship
    heroImage: field.upload({
      relationTo: "media",
      required: true,
    }),

    // 11. Group: Nested object schema and Payload named group
    seo: field.group({
      fields: {
        metaTitle: field.text({ maxLength: 70 }),
        metaDesc: field.textarea({ maxLength: 160 }),
      },
    }),

    // 12. Array: Repeatable rows with row count constraints
    variants: field.array({
      minRows: 1,
      maxRows: 10,
      fields: {
        sku: field.text({ required: true, uppercase: true }),
        price: field.money({ currency: "USD", required: true }),
      },
    }),

    // 13. Blocks: Discriminated polymorphic blocks with child validation
    layout: field.blocks({
      minRows: 1,
      maxRows: 10,
      blocks: {
        hero: {
          fields: {
            headline: field.text({ required: true }),
            subheading: field.text({ nullable: true }),
          },
        },
        quote: {
          fields: {
            quoteText: field.textarea({ required: true }),
            author: field.text({ required: true }),
          },
        },
      },
    }),

    // 14. RichText: Requires explicit AST schema validator
    description: field.richText({
      schema: z.record(z.string(), z.unknown()),
    }),

    // 15. Native: Escape hatch for custom/unsupported Payload field types
    coordinates: field.native({
      payload: { type: "point" },
      schema: z.tuple([z.number(), z.number()]),
    }),
  },
});
```

***

## Static Defaults vs. Dynamic Defaults

`@nexload-sdk/payload-schema` separates static values from runtime functions:

```ts
// 1. Static Default: Validated during defineEntity() at startup
field.number({
  defaultValue: 100,
});

// 2. Dynamic Default: Evaluated at runtime by Payload per write request
field.date({
  dynamicDefaultValue: ({ req, user, locale }) => new Date().toISOString(),
});
```

* Providing both `defaultValue` and `dynamicDefaultValue` throws `CONFLICTING_DEFAULT_CONFIGURATION`.
* Direct assignment to `payload.defaultValue` is prohibited and throws `RESERVED_PAYLOAD_OPTION`.
* Defaults do not append `.default()` to derived Zod schemas, keeping API request validation explicit.

***

## Advanced Schema Derivation Patterns

Use `entity.schema()` to generate input schemas for mutations, projections, and forms. The factory receives `fields` and `pick`; import Zod yourself with `import * as z from "zod"`. In browser code, also in the application, one `import { z } from "zod"` keeps all of Zod in the bundle, with the messages of every language: about 98 KB with gzip in place of 34 KB (esbuild, minified, Zod 4.6.7).

### 1. Picking Fields with Strictness and `optional: "auto"`

```ts
export const createItemSchema = catalogEntity.schema(({ pick }) =>
  pick(["title", "slug", "price", "stock", "layout"], {
    optional: "auto", // Automatically marks non-required fields optional
    strict: true,     // Rejects unexpected fields
  })
);
```

* With `{ optional: "auto" }`, any field whose definition does not have `required: true` becomes `.optional()`.
* An explicit `required` array (e.g. `required: ["stock"]`) takes precedence and forces listed keys to be required.
* `minRows` and `maxRows` are part of the derived schema. A field without `required: true` accepts an empty list whatever `minRows` is, as in Payload. With `required: true` and no `minRows`, Payload asks for one row, but the derived schema accepts `[]`: set `minRows: 1` as well.

### 2. Custom Field Transformations

```ts
export const catalogCardSchema = catalogEntity.schema(({ fields }) =>
  z.object({
    title: fields.title,
    slug: fields.slug,
    // Transform minor-unit cents into formatted dollar string
    priceDisplay: fields.price.transform((cents) => `$${(cents / 100).toFixed(2)}`),
  })
);
```

### 3. Cross-Field Refinements

```ts
export const inventoryUpdateSchema = catalogEntity.schema(({ fields }) =>
  z
    .object({
      stock: fields.stock,
      isActive: fields.isActive,
    })
    .refine((data) => !(data.stock === 0 && data.isActive), {
      message: "Cannot mark an out-of-stock item as active.",
      path: ["isActive"],
    })
);
```

### 4. Inferring TypeScript Types

```ts
export type CreateItemInput = z.input<typeof createItemSchema>;
export type CatalogCardDTO = z.infer<typeof catalogCardSchema>;
```

`z.input` is what a form or a typed client sends, and `z.infer` is what the schema returns. Both are typed for every factory. A relationship takes the input of its ID schema, and a `field.native()` has the types of its own schema: one annotated as `z.ZodType<string>` has the input `unknown`, so write `z.ZodType<string, string>`.

### 5. Stored Array Rows

A stored row of an array also has the `id` that Payload adds. The row schema refuses it, like every key that is not a field, so extend the row where a schema meets stored rows: in an operation output, or in a form that loads a document. `.strip()` in place of `.extend()` drops the `id`.

```ts
const { rows } = order.fields;
const storedRows = z.array(rows.schema.element.extend({ id: z.string().optional() }));
```

The new array has no `minRows` and `maxRows`. For a `nullable` field, write `rows.schema.unwrap().element`.

Each nested array needs the same, also one inside a group or a block: `.extend()` and `.strip()` change only one level. Rebuild the schema around it with the new array, or an operation answers 500 after the document is stored:

```ts
const rowId = { id: z.string().optional() };
const row = order.fields.rows.schema.element;
// `lines` is an array without `required: true`, so its schema is optional and nullable.
const lines = z.array(row.shape.lines.unwrap().unwrap().element.extend(rowId));
const storedRows = z.array(row.extend({ ...rowId, lines: lines.nullable().optional() }));
```

A group is rebuilt with `group.schema.extend({ lines: lines.nullable().optional() })`. A block has no typed `extend()`, so build it from a group with the same fields:

```ts
const heroFields = { title: field.text({ required: true }), lines: field.array({ fields: { sku: field.text({ required: true }) } }) };
const hero = field.group({ fields: heroFields }).schema;
const heroLines = z.array(hero.shape.lines.unwrap().unwrap().element.extend(rowId));

const storedLayout = z.array(z.discriminatedUnion("blockType", [
  hero.extend({
    ...rowId,
    blockName: z.string().nullable().optional(),
    blockType: z.literal("hero"),
    lines: heroLines.nullable().optional(),
  }),
]));
```

A group made outside the entity does not take its `relationshipIdSchema`. Set `idSchema` on the relationships in it.

***

## Payload Collection Layout Integration

Payload field compilation is decoupled from the core entity and imported from `@nexload-sdk/payload-schema/payload` (Node-only):

```ts
import type { CollectionConfig } from "payload";
import { payloadFields } from "@nexload-sdk/payload-schema/payload";
import { catalogEntity } from "./catalog.entity";

// Option A: Direct full export
export const CatalogCollection: CollectionConfig = {
  slug: "catalog",
  fields: payloadFields(catalogEntity).all(),
};

// Option B: Mixed export with tabs and sidebar layout
export const AdvancedCatalogCollection: CollectionConfig = {
  slug: "catalog",
  fields: [
    ...payloadFields(catalogEntity).pick(["title", "slug"]),
    {
      type: "tabs",
      tabs: [
        {
          label: "Pricing & Stock",
          fields: payloadFields(catalogEntity).pick(["price", "stock", "variants"]),
        },
        {
          label: "SEO & Media",
          fields: payloadFields(catalogEntity).pick(["seo", "heroImage", "description", "layout"]),
        },
      ],
    },
  ],
};
```

***

## Intrinsic Normalization & Runtime Semantics

### Normalization on Writes

When writing data through the Payload Admin UI or `payload.create` / `payload.update`, canonical normalization executes automatically in `beforeValidate`:

```ts
// Local API Write:
await payload.create({
  collection: "catalog",
  data: {
    title: "   Vintage Leather Jacket   ", // Normalized to "Vintage Leather Jacket"
    slug: "Vintage Leather Jacket",        // Normalized to "vintage-leather-jacket"
    variants: [
      { sku: "vlj-01", price: 15000 },     // sku normalized to "VLJ-01"
    ],
  },
});
```

### Null Semantics

Payload CMS represents empty or cleared fields as `null`. `null` and `undefined` skip the canonical check for all field kinds, also in groups, arrays, and blocks:

* Clearing optional fields with `null` succeeds without raising Zod type errors.
* An optional text, textarea, slug or date that arrives empty or blank (`""`, `"  "`, or `"---"` for a slug) is stored as `null`. So an emptied field passes its pattern and its length, and two emptied `unique` fields do not collide.
* Required fields without a value fail Payload's built-in validation ("This field is required."), reporting the exact path and field label. A `payload.validate` of your own replaces this check: see [Your Own Rule](#your-own-rule).

Rows that hold `""` from version 3 keep it until the next write of the document. The derived schema stays strict: it takes `""` for text only where no rule forbids it.

### Text Length and Dates

`minLength` and `maxLength` count UTF-16 units, as Payload does, so `"👍"` counts 2. `z.toJSONSchema()` keeps the bounds, but JSON Schema counts code points, so a client that checks with it can differ for emoji.

A datetime needs seconds and a timezone: `2026-01-01T10:00:00Z` or `2026-01-01T13:30:00+03:30`. It is stored in UTC. A value without seconds, such as `2026-01-01T10:00Z`, is refused.

### Date Objects

In `field.date()`, the runtime Payload hook accepts JavaScript `Date` instances and normalizes valid dates to ISO 8601 strings. Canonical and derived Zod schemas continue to expect ISO strings.

### Codec Safety

Built-in field normalizations (`trim`, `lowercase`, `uppercase`, `slug`, `date`) are implemented using Zod `.overwrite()` instead of unidirectional `.transform()`. This preserves codec reversibility so derived schemas can be encoded with `z.encode` (e.g., in `@nexload-sdk/payload-operations` outputs).

***

## Validation of Writes

### Errors Are Reported Together

Each compiled field with a canonical schema has a `validate`, which reports a wrong value as the text of the field. Payload collects all wrong fields, adds their labels, translates its own sentence and answers with one `ValidationError` (400). The Admin shows each text at its field.

```ts
import { ValidationError } from "payload";

try {
  await payload.create({ collection: "catalog", data });
} catch (error) {
  if (error instanceof ValidationError) {
    error.data.errors;
    // [{ path: "title", label: "Title", message: "…" }, { path: "variants.0.sku", label: "Variants 1 > Sku", message: "…" }]
  }
}
```

There is one entry for each field. Its message holds the first three issues, each with its path inside the value, such as `root.children: …` for a rich text.

### Language of the Messages

Zod writes the canonical messages in the language of its global configuration. Set it once, where the Payload config starts:

```ts
import * as z from "zod";
import { fa } from "zod/locales";

z.config(fa());
```

This setting holds for the whole process, not for one request.

It does not change the fixed English messages of `field.date()`: `Date is before minimum`, `Date is after maximum` and, for an invalid `Date` object from server code, `Invalid date`. For a bound in your own words, leave out `minimum` or `maximum` and write the rule in `schema`:

```ts
const from = "2026-01-01T00:00:00.000Z"; // the value is UTC in this form when the rule runs

const startsAt = field.date({
  schema: (date) => date.refine((value) => value >= from, "تاریخ باید از ۲۰۲۶ به بعد باشد"),
});
```

### Your Own Rule

Give your rule to the factory. Its text is reported with the other fields. There are two places:

**`schema`, for a rule about the value alone.** The rule gets the normalized value, is part of the derived schemas too, and Payload keeps its own checks:

```ts
const code = field.text({
  required: true,
  trim: true,
  pattern: /^\d{10}$/u,
  schema: (text) => text.refine((value) => value !== "0000000000", "Choose another code."),
});
```

**`payload.validate`, for a rule that needs the request, or for a field without a `schema` option** (`select`, `relationship`, `upload`, `group`, `array`, `blocks`). It gets the normalized value when the canonical check passes, and also `null` or `undefined` when there is no value.

:::caution
As in Payload, a `validate` of your own replaces the one of Payload. The canonical rule still holds, but Payload no longer asks:

* whether a `required` field has a value: a missing one is stored without an error;
* whether a value fits the `filterOptions` of a `select`, `relationship`, `upload` or `blocks` field;
* the check of the editor of a rich text.
  :::

Call the function of Payload for the rest. `payload/shared` exports one for each field type:

```ts
import type { TextFieldSingleValidation } from "payload";
import { text } from "payload/shared";

const isFreeCode: TextFieldSingleValidation = (value, options) =>
  value === "0000000000" ? "Choose another code." : text(value, options);

const code = field.text({ required: true, trim: true, payload: { validate: isFreeCode } });
```

A `validate` that you set on the compiled field instead does not switch the canonical rule off. The field is then refused alone, with the text of Zod, also when your function calls the compiled one.

### Fields That Are Refused Alone

These errors do not come together with the others, and their label is the one of the field alone (`Sku`, not `Variants 1 > Sku`):

* a field with an `admin.condition` on itself or on a container around it, whether the condition shows the field or hides it;
* a field in a block of a rich text;
* a compiled field with a replaced `validate`;
* a `group` value that is not an object.

### Drafts and the Trash

* A draft is stored with wrong values, as with native fields, and publishing refuses them. With `versions: { drafts: { validate: true } }` a draft is checked too. Code that reads drafts must accept unfinished values.
* In a draft, a value that the column cannot hold is not refused at its path. A date that is no date fails in the database adapter without a 400, but Postgres stores a word that it knows, such as `tomorrow`, as that date. An unknown `select` value fails the same way on Postgres, and a text in a number field is stored as `null`. A native field does the same. `drafts.validate` refuses such a value at its path.
* A stored wrong value in a field that is refused alone does not block a write that leaves a draft behind, also with `drafts.validate`. Publishing refuses it.
* A document with a stored value that breaks a rule can go to the trash and back.

### Stored Values and Tighter Rules

Payload sends the stored value of a field through the hooks and through `validate` when an update does not touch the field. Two rules follow:

* **A transform must be idempotent.** `h(h(x))` must equal `h(x)`, and the schema must accept `h(x)`. The same holds for a `beforeChange` hook of your own: `validate` sees its result.
* **A tighter rule needs a data migration.** A stored value that breaks it refuses every later update of the document, as with a native field. Correct the data first.

***

## Known Limitations

* **Hooks can see a wrong value:** `beforeValidate` and `beforeChange` hooks run before Payload reports the errors, as with native fields. Do not rely on a checked value there.
* **No shared blocks in `field.blocks()`:** `payload.blockReferences` is reserved. Use `field.native({ payload: { type: "blocks", blockReferences: ["hero"], blocks: [] } })`.
* **Custom `options.schema` transforms are not codec-safe:** Custom transformations passed to `options.schema(...)` cannot be inverted by `z.encode`. Use `.refine()` or `.overwrite()` if schemas are used in operation responses.
* **Strict pick default:** Calling `pick(keys)` without `{ optional: ... }` makes every key strictly required. Use `{ optional: "auto" }` to inherit field-level optionality.

***

## Troubleshooting & Diagnostics

### 1. `SCHEMA_UNAVAILABLE`

Occurs when deriving a schema that includes a `field.native()` defined without a `schema` parameter, or a container (`group`, `array`, `blocks`) that includes a schema-less native field.

```ts
// Solution: Provide the schema parameter
field.native({
  payload: { type: "point" },
  schema: z.tuple([z.number(), z.number()]),
});
```

### 2. `INVALID_ENTITY`

Thrown when passing a non-entity value to `payloadFields()`:

```ts
import { payloadFields } from "@nexload-sdk/payload-schema/payload";

// Throws PayloadSchemaError: INVALID_ENTITY
// @ts-expect-error - intentional misuse with non-entity
payloadFields({ name: "NotAnEntity" });
```

An entity of another major version of this package gives the same error. An entity, field or error of a second installed copy of the same major version is accepted.

### 3. `ASYNC_CANONICAL_SCHEMA_UNSUPPORTED`

Canonical schemas are parsed synchronously. Parsing raises `ASYNC_CANONICAL_SCHEMA_UNSUPPORTED` when a schema is async (e.g., contains `.refine(async ...)` or `.transform(async ...)`): at `defineEntity` time only when validating a static `defaultValue`, otherwise when a write parses a value. Move async checks into custom Payload collection hooks or derived API schemas.

### 4. Safe Introspection with `inspect()`

Inspect the runtime structure and field configurations safely without exposing internal state:

```ts
const inspection = catalogEntity.inspect();
console.log(inspection.name); // "CatalogItem"
console.log(inspection.fields.price?.currency); // "USD"
console.log(inspection.fields.variants?.nested?.sku?.kind); // "text"
console.log(inspection.fields.layout?.blocks?.hero?.headline?.kind); // "text"
```

### 5. Error Handling Helper

Use `isPayloadSchemaError()` to catch and format entity definition failures:

```ts
import { isPayloadSchemaError } from "@nexload-sdk/payload-schema";

try {
  // defineEntity(...)
} catch (error) {
  if (isPayloadSchemaError(error)) {
    console.error(`[${error.code}] in phase ${error.phase}: ${error.message}`);
  }
}
```

***

## Migrating to 4.0

No column and no index changes, and no deploy order is needed. The [changelog](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-schema/CHANGELOG.md) has every change.

### 1. Import Zod Yourself

`schema()` no longer passes `z`.

**Before (3.x):**

```ts
export const cardSchema = productEntity.schema(({ fields, z }) =>
  z.object({ title: fields.title }),
);
```

**After (4.0):**

```ts
import * as z from "zod";

export const cardSchema = productEntity.schema(({ fields }) =>
  z.object({ title: fields.title }),
);
```

1. Find the uses: `rg -nU "\.schema\(\s*\(\{[^}]*\bz\b" --type ts`.
2. Remove `z`, or `z: name`, from the parameter.
3. Add `import * as z from "zod"` when the file has no value import of Zod. With `z: name`, also rename `name` to `z` in the factory.
4. Change `import { z } from "zod"` to the namespace form in every file that a browser bundle reaches.
5. Run the type check. It reports a `z` that is left.

### 2. Errors Come From `validate`

**Before (3.x):** a hook threw at the first wrong field, without a label, so projects wrapped the hooks.

```ts
const fields = payloadFields(orderEntity).all().map(addLabelToHookErrors);
```

**After (4.0):** Payload reports all fields with labels. Remove the wrapper. A translation moves to `z.config()`, except for the [bounds of a date](#language-of-the-messages). Move a `validate` that you set on a compiled field into the factory: into `schema` for a rule about the value alone, else into `payload.validate`, which still [replaces Payload's own checks](#your-own-rule), `required` included.

```ts
const fields = payloadFields(orderEntity).all();
```

### 3. Other Changes

| | Before (3.x) | After (4.0) |
| --- | --- | --- |
| Drafts | a wrong value is refused | stored, unless `drafts.validate` is on; publishing refuses it |
| Trash | a stored wrong value blocks it | allowed |
| A `beforeChange` hook that gives another shape than the schema accepts | stored | refused |
| An optional text, textarea, slug or date that somebody empties | `""`, or refused by a rule | `null`; old rows keep `""` until the next write |
| Slug `"---"` | parses to `""` | refused; a static default of `""` fails in `defineEntity` |
| `minRows`, `maxRows` | not in a derived schema | in it; a static default outside the bounds fails in `defineEntity` |
| Optional `array` or `blocks` with `minRows` and no rows | refused | accepted; set `required: true` to refuse it |
| Text length | code points | UTF-16 units |
| A datetime without seconds, such as `2026-01-01T10:00Z` | accepted with Zod 4.4 and earlier | refused; send `2026-01-01T10:00:00Z`, also as `minimum`, `maximum` or `defaultValue`. An `<input type="datetime-local">` leaves the seconds out |
| Class of the schema of a text with a rule | `ZodPipe` | `ZodString` |
| Fields of an entity with `relationshipIdSchema`, used in an entity without it | its relationships accept every string or number | they keep the ID schema of the first entity |
| Nested relationship with `relationshipIdSchema` | typed `string \| number` | typed as the output of `relationshipIdSchema` |
| `z.input` of a text, number, boolean, date, select or relationship | `unknown` | typed like the value; a relationship like the input of its ID schema |
| `payload.blockReferences` in `field.blocks()` | Payload fails in `buildConfig` | `RESERVED_PAYLOAD_OPTION` in `defineEntity` |
| Entities of another major version | – | refused; update every package that defines or compiles entities together |

***

## Migrating to 3.0

Version 3.0 brings browser safety, codec compatibility, blocks fields, and predictable null handling.

### New in 3.0

* **`field.blocks()`**: Discriminated polymorphic block containers with per-block schemas and child validation hooks.
* **`pick(..., { optional: "auto" })`**: Automatically marks fields without `required: true` as optional in derived schemas while preserving explicit required overrides.
* **`Date` accepted by the date hook**: The runtime `field.date()` hook accepts JavaScript `Date` instances and normalizes valid dates to ISO 8601 strings.
* **Composite child optionality & nullability**: Inside `group`, `array`, and `blocks`, non-required child fields are automatically optional and accept `null` (`key?: T | null`), so stored Payload documents with empty fields or rows omitting optional children pass. An array row still refuses the `id` that Payload adds: see [Stored Array Rows](#5-stored-array-rows).
* **Reserved block child names**: Block child fields cannot be named `id`, `blockName`, or `blockType`; doing so throws `PayloadSchemaError` (`INVALID_FIELD_CONFIGURATION`) at definition time.

### Breaking Changes

Below are the before and after patterns for each breaking change.

### 1. Payload Compilation Moved to `/payload` Subpath

Entity definitions no longer carry a `.payload` facade on the entity object. Payload compilation is now imported from `@nexload-sdk/payload-schema/payload` (Node-only), making the root entry browser-safe.

**Before (2.0):**

```ts
import { defineEntity, field } from "@nexload-sdk/payload-schema";

export const articleEntity = defineEntity({ /* ... */ });

export const Articles = {
  slug: "articles",
  // In 2.0, compiled fields were accessed via property on the entity:
  fields: articleEntity["payload"]["all"](),
};
```

**After (3.0):**

```ts
import { defineEntity, field } from "@nexload-sdk/payload-schema";
import { payloadFields } from "@nexload-sdk/payload-schema/payload";

export const articleEntity = defineEntity({
  name: "Article",
  fields: {
    title: field.text({ required: true }),
  },
});

export const Articles = {
  slug: "articles",
  fields: payloadFields(articleEntity).all(),
};
```

### 2. Zod Peer Dependency Floor Raised to 4.1

Zod 4.1.0 or higher is required to support Zod codec methods (`z.encode` / `z.decode`).

**Before (2.0):**

```json
{
  "peerDependencies": {
    "zod": ">=4.0.0 <5.0.0"
  }
}
```

**After (3.0):**

```json
{
  "peerDependencies": {
    "zod": ">=4.1.0 <5.0.0"
  }
}
```

### 3. Null Passes Canonical Validation Hooks

In 2.0, clearing an optional field by passing `null` caused Zod to throw a `ValidationError` unless the field was explicitly declared `nullable: true`. In 3.0, `null` passes through canonical hooks unchanged (like `undefined`), allowing empty optional fields to clear cleanly.

**Before (2.0):**

```ts
// Required nullable: true to allow clearing optional fields in database writes:
subtitle: field.text({ nullable: true }),

// Clearing without nullable: true threw ValidationError:
// "Expected string, received null"
await payload.update({
  collection: "articles",
  id: "1",
  data: { subtitle: null },
});
```

**After (3.0):**

```ts
// Optional fields without nullable: true allow null to pass through:
subtitle: field.text(),

// Clears field cleanly; required fields fail Payload's "This field is required." check:
await payload.update({
  collection: "articles",
  id: "1",
  data: { subtitle: null },
});
```

### 4. Date Objects Accepted by Date Hook

In 2.0, passing JavaScript `Date` instances to Payload writes failed canonical validation because the hook strictly required ISO strings. In 3.0, the runtime hook accepts valid `Date` objects and converts them to ISO strings.

**Before (2.0):**

```ts
// Threw ValidationError: "Expected string, received object"
await payload.create({
  collection: "events",
  data: {
    eventDate: new Date(),
  },
});
```

**After (3.0):**

```ts
// Accepted and normalized to ISO string by runtime hook:
await payload.create({
  collection: "events",
  data: {
    eventDate: new Date(),
  },
});
```

### 5. Built-in Normalizations Are Codec-Safe (`.overwrite`)

In 2.0, text transformations like `trim: true` and `lowercase: true` used unidirectional `.transform()`, which causes `z.encode` to fail. In 3.0, normalizations use `.overwrite()`, making derived schemas compatible with codec encoding.

**Before (2.0):**

```ts
import { defineEntity, field } from "@nexload-sdk/payload-schema";
import * as z from "zod";

const productEntity = defineEntity({
  name: "Product",
  fields: {
    title: field.text({ trim: true }),
  },
});

const productSchema = productEntity.schema(({ fields }) => fields.title);
// Failed: unidirectional transform cannot be encoded
z.encode(productSchema, "  widget  ");
```

**After (3.0):**

```ts
import { defineEntity, field } from "@nexload-sdk/payload-schema";
import * as z from "zod";

const productEntity = defineEntity({
  name: "Product",
  fields: {
    title: field.text({ trim: true }),
  },
});

const productSchema = productEntity.schema(({ fields }) => fields.title);
// Succeeds: .overwrite() produces codec-safe schemas for operation outputs
const encoded = z.encode(productSchema, "  widget  ");
```

### 6. Composite Children Without `required: true` Are Optional and Nullable

In 2.0, composite containers (`group`, `array`, `blocks`) constructed their canonical object schemas directly from child schemas, causing stored documents with `null` (Payload's empty field representation) or rows omitting optional children to fail validation. In 3.0, any child field not declared `required: true` inside a composite container is automatically optional and nullable (`child.schema.nullable().optional()`).

**Before (2.0):**

```ts
const userEntity = defineEntity({
  name: "User",
  fields: {
    meta: field.group({
      fields: {
        tag: field.text({ required: true }),
        note: field.text(), // In 2.0, note was required in canonical schema
      },
    }),
  },
});

// Stored Payload document with empty note failed canonical parse:
// "Invalid input: expected string, received null"
userEntity.fields.meta.schema.parse({ tag: "vip", note: null });
```

**After (3.0):**

```ts
const userEntity = defineEntity({
  name: "User",
  fields: {
    meta: field.group({
      fields: {
        tag: field.text({ required: true }),
        note: field.text(), // In 3.0, non-required child is optional and nullable (key?: string | null)
      },
    }),
  },
});

// Parses cleanly for both null and omitted values:
userEntity.fields.meta.schema.parse({ tag: "vip", note: null }); // { tag: "vip", note: null }
userEntity.fields.meta.schema.parse({ tag: "vip" });             // { tag: "vip" }
```

### 7. Reserved Child Field Names in Blocks

In 3.0, block definitions reject child fields named `id`, `blockName`, or `blockType` at definition time with `PayloadSchemaError` (`INVALID_FIELD_CONFIGURATION`), as these names are reserved by Payload blocks runtime metadata.

**Before (2.0):**
Blocks were not supported in 2.0.

**After (3.0):**

```ts
// Throws PayloadSchemaError (code: "INVALID_FIELD_CONFIGURATION"):
field.blocks({
  blocks: {
    hero: {
      fields: {
        id: field.text(), // Reserved name: throws at definition time
      },
    },
  },
});
```
