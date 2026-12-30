# Factory and error contract

## Canonical order

Text executes type, trim, case, length in UTF-16 units, pattern, then same-type customizer. Slug executes NFKC, trim, lowercase, whitespace/underscore conversion, dash collapse, and edge trimming, then length with a minimum of 1. Number is finite; money is always a safe integer. Date requires seconds and an explicit timezone, compares instants, and normalizes UTC. Its steps leave a text that is no date to the format issue and never throw.

Each factory builds its schema once, from one `z.string()` or `z.number()` with checks. `defineEntity` keeps it unless `relationshipIdSchema` reaches the field. `lengthCheck` serves texts and rows; an optional array or blocks field accepts `[]` whatever `minRows` is.

Schema customizers preserve input/output type, run last, and must not hide thrown or async behavior.

Relationship/upload support:

```text
mono one  -> ID
mono many -> ID[]
poly one  -> { relationTo, value: ID }
poly many -> Array<{ relationTo, value: ID }>
```

Populated documents are never canonical relationship values. Group/array consumer schemas are strict and require every data descendant to have a schema. Non-required children in composite containers (group, array, blocks) are optional and nullable (`child.schema.nullable().optional()`). Block child fields cannot be named `id`, `blockName`, or `blockType` (`INVALID_FIELD_CONFIGURATION` at definition time).

## Default precedence

Definition checks run in this order:

1. reject simultaneous static and dynamic defaults;
2. require a canonical schema for a static default;
3. parse the static default;
4. retain a dynamic default as an opaque native function.

`payload.defaultValue` is always reserved. Neither mode adds Zod `.default()`.

## Error boundary

`PayloadSchemaErrorCode` remains exactly `keyof PayloadSchemaErrorDataMap`. Configuration/definition/compiler/schema-derivation failures use structured package errors. Runtime canonical value failures through Payload end in a Payload `ValidationError`, from the text that the compiled `validate` returns. `instanceof PayloadSchemaError` and `isPayloadSchemaError` accept the error of a second installed copy by its brand; a subclass accepts only its own.

Serialized package error data may contain bounded identifiers, constraint values, issue code/path/message summaries, operation, and cause name. It must not contain:

- rejected input or default value;
- schema or full field/config objects;
- function source;
- secrets;
- stack;
- serialized cause.

The instance may retain a native `cause` for debugging, but `toJSON()` excludes cause and stack.

## High-risk regression cases

- `CONFLICTING_DEFAULT_CONFIGURATION` precedes schema availability/default parsing.
- schema-less static default is `INVALID_FIELD_CONFIGURATION`.
- `SCHEMA_UNAVAILABLE` preserves first blocking descendant path.
- async encounter becomes `ASYNC_CANONICAL_SCHEMA_UNSUPPORTED`, phase `definition`.
- native layout fields fail; native data fields compile; a native field without a schema keeps its own `validate` by identity.
- `payload.blockReferences` in `field.blocks()` is `RESERVED_PAYLOAD_OPTION`.
- a value that is no entity gives `INVALID_ENTITY`, and the message names the major version.
- a Zod issue inside a value keeps the path of its field; the inner path stands in the message.
