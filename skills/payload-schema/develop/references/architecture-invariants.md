# Architecture boundaries

## Public and private state

Field definitions expose runtime `kind` and `schema`; Payload branding is TypeScript-only. Symbols from `Symbol.for`, in `src/internal/brands.ts`, carry the private field seed and the entity binding, so another installed copy of the same format version can read them. The number after `@` in the key is that version. `defineEntity` binds names, paths, defaults, nested descendants, and relationship ID schemas into frozen, non-enumerable state on the entity.

Entity definitions expose `name`, `idSchema`, `fields`, `schema()`, and `inspect()`. They do not carry a `.payload` facade on the entity object. Payload compilation lives in `@nexload-sdk/payload-schema/payload` via `payloadFields(entity)`. Value imports of `payload` outside `src/payload/**` are forbidden, ensuring the root package entry remains pure and browser-safe.

Do not describe entity state as a definition-time snapshot. Current factory seeds retain consumer-provided option references, including nested `payload` extras, until compilation. Mutating those input objects after `defineEntity` can change later compiled output. Consumer guidance must say not to mutate them; fixing snapshot behavior belongs to a separate package change.

There is no WeakMap registry, global singleton, metadata reflection, or public IR export. Zod is imported as a namespace in every source file, and nothing stores or exports the namespace object: either brings all of Zod into a browser bundle.

## Compilation and cloning

Each top-level definition produces one top-level Payload field. Every `payloadFields` call compiles fresh output:

- arrays and plain objects clone recursively by property descriptor;
- cloning does not execute getters;
- functions, RegExp, editor/component objects, Map, Set, and class instances remain references;
- compiler-owned keys override or reject consumer extras;
- `all` keeps declaration order and `pick` keeps caller order;
- non-entities passed to `payloadFields` fail with `PayloadSchemaError` (`INVALID_ENTITY`).

Test both independence between compilation calls and getter non-execution. Do not equate fresh compiled containers with immutable input seeds.

## Write boundary

A compiled field with a canonical schema has three parts:

| Part | Place | Work |
| --- | --- | --- |
| `canonical-hook.ts` | after the consumer's `beforeValidate` hooks | returns the parsed value, or a wrong value as it is; throws only for an async schema and for a `group` value that is not an object |
| `canonical-validate.ts` | `validate` | gives the canonical issues as one text, then asks the consumer's `validate`, or `validations[type]` of Payload |
| `canonical-guard.ts` | after the consumer's `beforeChange` hooks | throws for a wrong value that `validate` may not report |

What `validate` answers:

| Value | Answer |
| --- | --- |
| `null`, `undefined` | consumer or Payload |
| empty text, textarea, slug or date of an optional field | consumer or Payload, with `null` |
| `""`, or a number for `array` and `blocks`, with `event: "onChange"` | consumer or Payload |
| does not parse | the first three issues, with their paths inside the value |
| parses | consumer or Payload, with the parsed value |

The guard throws on its own when `validate` was replaced, when the field or a container around it has an `admin.condition`, and when the field is not below the fields of the collection, as in a block of a rich text. It never asks a condition, because a hook of another field can have changed its input. It passes a draft without `drafts.validate`, and a stored, unchanged value in a write that moves a document to the trash or back or leaves a draft behind.

Further rules:

- `undefined` and `null` skip the canonical check. Payload's required validator handles presence when `required: true`. A consumer's `validate` replaces that validator, as in Payload, so it also decides about a missing value.
- The messages of a date bound and of an invalid `Date` object are fixed texts in `src/fields/index.ts`; `z.config()` does not change them.
- For `field.date()`, runtime hooks accept valid JavaScript `Date` instances and convert them to ISO strings before canonical validation.
- Built-in normalizations (`trim`, `lowercase`, `uppercase`, `slug`, `date`) use Zod `.overwrite()` instead of `.transform()`, ensuring codec reversibility for `z.encode`.
- With `locale: "all"` a localized field is normalized and checked for each locale. The label of an error names the locale.
- Payload checks stored values with every update. Do not skip them: a stored invalid draft could then be published.

Canonical data failures end in a Payload `ValidationError`:
- Payload makes it from the texts of all `validate` functions; the guard and the hook make their own with `req` and the resolved label;
- each field has one entry at its dot path, such as `gallery.0.alt` or `layout.0.headline`;
- they never become `PayloadSchemaError`.

A field without a canonical schema gets no hook and keeps its own `validate`. On a write, group, array, and blocks parents check container shape, nullability, row bounds, and blockType discriminator; each nested field checks its own value. Inside composite containers (group, array, blocks), child fields not declared `required: true` are optional and nullable (`child.schema.nullable().optional()`). Payload row IDs survive lifecycle processing: array item schemas exclude Payload row metadata, but `field.blocks()` member schemas accept optional `id` (string) and `blockName` (string | null). Block child fields cannot be named `id`, `blockName`, or `blockType`.

## Async boundary

Canonical parsing is synchronous. Do not inspect private Zod metadata. Catch the public sync-parser Promise encounter and convert it to `ASYNC_CANONICAL_SCHEMA_UNSUPPORTED` with phase `definition`. Because refinements may be conditional, detection can occur only on the first value that exercises the async path.
