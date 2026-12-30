# Consumer contract

## Ownership

| Concern | Owner |
|---|---|
| intrinsic type, constraints, same-type normalization, nullability | entity field |
| static default validation | entity field |
| required presence, persistence, hooks, access, drafts, localization, layout | Payload collection |
| cross-field, request, database, workflow, authorization | application or Payload lifecycle |
| stored document types | Payload-generated types |
| populated response validation | explicit application output schema |

Do not move collection lifecycle to an entity during migration.

## Public facade & entry split

- `@nexload-sdk/payload-schema` (root): Pure and browser-safe. Contains `defineEntity`, `field`, `defaultIdSchema`, `PayloadSchemaError`, `isPayloadSchemaError`, and definition types.
- `@nexload-sdk/payload-schema/payload`: Node and Payload config only. Exports `payloadFields(entity)`, which compiles entities into Payload fields that normalize and check each write.

```ts
import { defineEntity, field } from "@nexload-sdk/payload-schema"
import { payloadFields } from "@nexload-sdk/payload-schema/payload"
import * as z from "zod"

const product = defineEntity({
  name: "Product",
  fields: {
    title: field.text({ required: true, trim: true }),
    inventory: field.number({
      integer: true,
      safe: true,
      defaultValue: 0,
    }),
  },
})

const fields = payloadFields(product).pick(["title", "inventory"])
const createSchema = product.schema(({ pick }) =>
  pick(["title", "inventory"], { optional: "auto" }),
)
const cardSchema = product.schema(({ fields }) => z.object({ title: fields.title }))
```

`payloadFields(entity)` provides:
- `.all()`: preserves declaration order.
- `.field(key)`: compiles a single named field.
- `.pick(keys)`: preserves caller order.

Every call returns fresh plain containers. Calling `payloadFields()` with a non-entity throws `PayloadSchemaError` with code `INVALID_ENTITY`.

`entity.schema()` may return any Zod schema. It passes `fields` and `pick`; import Zod yourself, as a namespace in browser code. `pick` is strict and required by default. Passing `{ optional: "auto" }` marks fields without `required: true` as optional automatically, while an explicit `required: [...]` array takes precedence.

## Null semantics & Date handling

- **Null pass-through:** Payload stores empty or cleared fields as `null`. `null` and `undefined` skip the canonical check for all fields. An optional text, textarea, slug or date that is empty or blank is stored as `null`; rows from version 3 can hold `""` until the next write. Clearing optional fields with `null` succeeds cleanly. Required fields without a value fail Payload's built-in check ("This field is required.") rather than raising a Zod type error, unless a `payload.validate` replaces that check.
- **Date acceptance:** In `field.date()`, the runtime Payload hook accepts JavaScript `Date` instances and converts valid dates to ISO 8601 strings. Canonical and derived schemas remain strict ISO strings, with seconds and a timezone: `2026-01-01T10:00Z` is refused.

## Validation of writes

1. A `beforeValidate` hook, after the consumer's own, normalizes a value that fits and leaves a wrong one as it is.
2. The compiled `validate` reports the canonical issues, then asks the `validate` given in the `payload` option of the factory, or the one of Payload. Payload collects all wrong fields into one `ValidationError` with their labels.
3. A last `beforeChange` hook refuses, alone, what `validate` may not report: a field with an `admin.condition` on itself or around it, a field in a block of a rich text, a field whose compiled `validate` was replaced.

There is one error for each field; its message holds the first three issues, each with its path inside the value. The language comes from `z.config()` of the application. The messages `Date is before minimum`, `Date is after maximum` and `Invalid date` of `field.date()` are fixed: for a bound in other words, use `schema: (date) => date.refine(...)` in place of `minimum` or `maximum`.

- **Own rule about the value alone:** use `schema: (schema) => schema.refine(...)` of the factory. Payload keeps its own checks, and derived schemas get the rule.
- **Own rule with the request, or a field without a `schema` option:** use `payload.validate` of the factory. It replaces the `validate` of Payload: `required`, the `filterOptions` of a `select`, `relationship`, `upload` or `blocks` field, and the check of a rich text editor are no longer asked. It also gets `null` and `undefined`. Call the function of Payload for the rest, for example `text(value, options)` from `payload/shared`.
- **Compiled field:** a function set on the compiled field makes its field be refused alone, also when it calls the compiled one.
- **Drafts:** a wrong value is stored unless `versions.drafts.validate` is on; publishing refuses it. In a draft, a value that the column cannot hold is not refused at its path, as with native fields.
- **Stored values:** Payload sends them through the same steps with every update. A transform must be idempotent, its result must fit the schema, and a tighter rule needs a data migration first.

## Codec safety

Built-in field normalizations (`trim`, `lowercase`, `uppercase`, `slug`, `date`) use Zod `.overwrite()` rather than unidirectional `.transform()`. This preserves codec reversibility so derived schemas can be encoded with `z.encode` (e.g., in operation outputs). User transforms in `options.schema(...)` are not codec-safe.

## Composite child optionality

- **Composite child optionality:** Inside `field.group()`, `field.array()`, and `field.blocks()`, any child field not declared `required: true` is automatically optional and nullable in the canonical schema (`key?: T | null`, via `child.schema.nullable().optional()`). This allows stored Payload documents with empty fields (`null`) or omitted keys to pass. The `id` of a stored array row is still refused: see [field selection](field-selection.md).
- **Reserved block child names:** Block child fields cannot be named `id`, `blockName`, or `blockType`; attempting to do so throws `PayloadSchemaError` with code `INVALID_FIELD_CONFIGURATION` at definition time.
- **Row bounds:** `minRows` and `maxRows` are part of the derived schema. `[]` passes unless `required: true`.
- **Relationship IDs:** `relationshipIdSchema` of the entity also reaches, and types, the relationships inside containers.
- **Inspection:** `inspect()` has the fields of a container in `nested`, and those of a blocks field in `blocks`, by block slug.

## Defaults

| Configuration | Result |
|---|---|
| `defaultValue` only | parsed once at `defineEntity`; canonical result goes to Payload |
| `dynamicDefaultValue` only | native function forwarded opaquely |
| both | `CONFLICTING_DEFAULT_CONFIGURATION`, phase `definition` |
| `payload.defaultValue` | `RESERVED_PAYLOAD_OPTION` |
| static default without canonical schema | `INVALID_FIELD_CONFIGURATION` |

Neither default mode adds Zod `.default()`.

## Schema availability

A native field without `schema` compiles for Payload but is absent from typed `context.fields`. Picking it in JavaScript fails; a schema-less descendant blocks its containing group/array/blocks container.

Expected diagnostic:

```text
code: SCHEMA_UNAVAILABLE
phase: schema-derivation
reason: native-without-schema | schema-less-descendant
blockingFieldPath: first schema-less descendant when nested
```

Unknown keys fail at compile time in TypeScript and with `UNKNOWN_FIELD` at runtime in JavaScript. Never compensate by silently omitting requested data.

Canonical field schemas must be synchronous. An async path discovered during a sync parse raises `ASYNC_CANONICAL_SCHEMA_UNSUPPORTED`; arbitrary derived schemas may themselves be async because the entity does not execute them.
