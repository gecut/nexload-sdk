---
"@nexload-sdk/payload-schema": major
---

Correct empty values, slugs, row bounds, text length and the types of nested relationships. Accept entities and fields of a second installed copy.

| | Before | After |
| --- | --- | --- |
| An optional text, textarea, slug or date that somebody empties | `""` stored, or refused by a pattern or a length; a date ends in a `RangeError` | `null` stored; a stored `""` becomes `null` with the next write of the document |
| A slug that normalizes to an empty text, such as `"---"` | parses to `""` | refused by the schema; stored as `null` in an optional field; a static default such as `""` fails in `defineEntity` |
| `minRows` and `maxRows` | not in a schema from `entity.schema()` | in it; a static default outside the bounds fails in `defineEntity` |
| An optional `array` or `blocks` with `minRows` and no rows | refused | accepted, as in Payload |
| Length of a text | code points: `"👍"` counts 1 | UTF-16 units, as in Payload: `"👍"` counts 2 |
| A datetime without seconds, such as `2026-01-01T10:00Z` or `2026-01-01T10:00+03:30` | accepted with Zod 4.4 and earlier | refused: Zod 4.5 and later need the seconds. As `minimum`, `maximum` or `defaultValue` it fails when the module loads |
| Class of the schema of a text with a rule or a normalization | `ZodPipe` | `ZodString` |
| A relationship in a `group`, `array` or `blocks`, with `relationshipIdSchema` | typed `string \| number` | typed as the output of `relationshipIdSchema` |
| `z.input` of a text, number, boolean, date, select or relationship | `unknown` | typed like the value; a relationship like the input of its ID schema |
| Fields of an entity with `relationshipIdSchema`, used in a second entity that sets none | its relationships accept every string or number | they keep the ID schema of the first entity; set `relationshipIdSchema` on the second one to replace it |
| `payload.blockReferences` in `field.blocks()` | Payload fails in `buildConfig` | `RESERVED_PAYLOAD_OPTION` in `defineEntity` |
| Entities and fields of version 3 | – | not accepted by version 4: `payloadFields()` throws `INVALID_ENTITY`, `defineEntity()` a `TypeError` |

What to do:

- A query that looks for an emptied text must look for `null` too:

  ```ts
  // before
  where: { subtitle: { equals: "" } }
  // after, while old rows can still hold ""
  where: { or: [{ subtitle: { equals: "" } }, { subtitle: { equals: null } }] }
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
  const publishedAt = input.value ? new Date(`${input.value}+03:30`).toISOString() : null;
  ```

- Raise `maxLength` where people write emoji up to the limit.
- Fix the new type errors of nested relationship IDs. Before, such a number compiled and failed at run time:

  ```ts
  const order = defineEntity({
    name: "Order",
    relationshipIdSchema: z.uuid(),
    fields: { buyer: field.group({ fields: { user: field.relationship({ relationTo: "users", required: true }) } }) },
  });
  type Buyer = z.infer<typeof order.fields.buyer.schema>;

  const before: Buyer = { user: 7 }; // compiled in version 3, a type error now
  const after: Buyer = { user: "4b1c3a52-7f0e-4c55-9d0e-0a6f4f6a2f11" };
  ```

- Fix the new type errors where a form or a typed client gives a derived schema a value of the wrong type. Before, it compiled and failed at run time:

  ```ts
  const post = defineEntity({ name: "Post", fields: { slug: field.slug({ required: true }) } });
  const operations = defineCMSOperations({
    posts: { get: operation({ input: z.object({ slug: post.fields.slug.schema }), output: z.object({}) }) },
  });

  client.posts.get({ slug: 123 }); // compiled in version 3, a type error now
  ```

- Extend the rows of an `array` in a schema for stored documents. This is not new: Payload adds an `id` to each row, and the row schema refuses it.

  ```ts
  const storedRows = z.array(order.fields.rows.schema.element.extend({ id: z.string().optional() }));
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
