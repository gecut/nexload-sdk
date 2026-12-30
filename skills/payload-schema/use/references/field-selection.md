# Field selection

## Built-in shapes

| Factory | Canonical value |
|---|---|
| `text`, `textarea`, `slug` | string, length in UTF-16 units; slug normalizes NFKC/lowercase/separators and is never empty; trim/case use `.overwrite()` |
| `number` | finite number with configured constraints |
| `money` | safe integer in minor units; currency is metadata |
| `boolean` | boolean |
| `date` | datetime with seconds and timezone, normalized to UTC ISO; runtime hook accepts `Date` instances |
| `select` | one literal or an array of literals |
| `relationship`, `upload` | ID or polymorphic `{ relationTo, value }`; array when `hasMany` |
| `group` | strict object when every data descendant has a schema |
| `array` | array of strict objects within `minRows` and `maxRows`; Payload row IDs excluded |
| `blocks` | array of objects discriminated by `blockType` within `minRows` and `maxRows`; Payload `id`/`blockName` accepted |
| `richText` | consumer-provided schema; editor/config stays native |
| `native` | consumer schema when provided; otherwise Payload-only |

Use field option types and current docs for exact constraints. Do not infer undocumented conversion, formatting, slug synchronization, populated documents, or editor behavior.

## Relationship matrix

```text
mono + one  -> ID
mono + many -> ID[]
poly + one  -> { relationTo: slug, value: ID }
poly + many -> Array<{ relationTo: slug, value: ID }>
```

An explicit field `idSchema` overrides the entity relationship ID schema. Populated documents never enter canonical relationship schemas.

## Blocks decision

Use `field.blocks` for polymorphic, discriminated block containers:

```ts
const content = field.blocks({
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
  minRows: 1,
  maxRows: 10,
})
```

The canonical schema parses an array of rows discriminated by `blockType`. Child fields retain their own canonical validation hooks. Stored rows accept Payload-managed `id` and `blockName`. Without `required: true` an empty list passes `minRows`, as in Payload.

`payload.blockReferences` is reserved. For shared blocks use `field.native({ payload: { type: "blocks", blockReferences: ["hero"], blocks: [] } })`.

## Native decision

Use `field.native` only for a data-affecting Payload field unsupported by a built-in factory:

```ts
const location = field.native({
  payload: { type: "point" },
  schema: z.tuple([z.number(), z.number()]),
})
```

Omit `schema` only when the value is intentionally excluded from every consumer canonical contract. Static defaults then remain unavailable, while dynamic defaults are allowed.

Keep `tabs`, `row`, `collapsible`, and other layout fields directly in the collection:

```ts
{
  type: "tabs",
  tabs: [
    { label: "Main", fields: payloadFields(product).pick(["title", "slug"]) },
  ],
}
```

For groups, arrays, and blocks, a schema-less native child blocks the parent canonical schema. Payload compilation still works. Either provide the child schema, move the native field outside the canonical container, or compose the use-case schema explicitly without pretending the parent is complete.

Payload may add row metadata such as `id` during persistence. On a write, an array or blocks field checks only its shape and row bounds, and each child checks its own value. Non-required children inside group, array, and blocks are optional and nullable (`child.schema.nullable().optional()`). Array item schemas exclude Payload row metadata: a stored row fails in them, also with `pick(..., { strict: false })`, which loosens only the top level. Where a schema meets stored rows, as in an operation output, use `z.array(entity.fields.rows.schema.element.extend({ id: z.string().optional() }))`, or `.element.strip()` to drop the `id`. The new array has no `minRows` and `maxRows`. Both change only one level: each nested array, also one inside a group or a block, needs the same, and the schema around it is rebuilt with the new array (`row.extend({ id, lines: storedLines.nullable().optional() })`). `field.blocks()` member schemas accept optional `id` (string) and `blockName` (string | null). Child fields inside a block cannot be named `id`, `blockName`, or `blockType`.
