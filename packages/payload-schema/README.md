# @nexload-sdk/payload-schema

**Define Payload CMS field validation and normalization once, then compile to Payload fields and Zod 4 schemas.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/payload-schema/) · [API reference](https://gecut.github.io/nexload-sdk/packages/payload-schema/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payload-schema)](https://www.npmjs.com/package/@nexload-sdk/payload-schema)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Edge | Browser | Payload 3](https://img.shields.io/badge/runtime-Node%20%7C%20Edge%20%7C%20Browser%20%7C%20Payload%203-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Caveats](#caveats)
- [Migration](#migration)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/payload-schema` is a single-source-of-truth schema layer for Payload 3 and Zod 4. You define an entity's intrinsic fields once with `defineEntity` and `field` in the browser-safe root entry, derive Zod schemas for forms and APIs via `entity.schema()`, and compile Payload collection fields that normalize and check each write via `@nexload-sdk/payload-schema/payload` on the server. It is for full-stack TypeScript teams who want forms, RPC contracts, and CMS persistence to share identical validation rules.

What it is not:

- Not a collection or access-control builder; collections, hooks, and persistence types stay in Payload.
- Not a CRUD DTO generator or populated-relationship modeler.
- Not a replacement for the rules of Payload: required values, unique values, drafts and translations stay with Payload.

## Philosophy

- **Single source of truth:** Intrinsic validation and normalization live in one `defineEntity` definition instead of drifting between frontend Zod schemas and Payload fields.
- **Browser-safe root, Node-only compiler:** Separating `@nexload-sdk/payload-schema` from `@nexload-sdk/payload-schema/payload` keeps Payload server code out of client bundles.
- **Codec-safe normalizations:** Built-in normalizations (`trim`, `lowercase`, `uppercase`, `slug`, `date`) use `.overwrite()` so derived schemas work with `z.encode`.
- **Payload types remain authoritative:** The package compiles fields and Zod schemas without replacing `payload-types.ts`.

## Install

```bash
pnpm add @nexload-sdk/payload-schema payload zod
# or
npm install @nexload-sdk/payload-schema payload zod
# or
yarn add @nexload-sdk/payload-schema payload zod
# or
bun add @nexload-sdk/payload-schema payload zod
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `payload` | `>=3.95.0 <4.0.0` | Required |
| `zod` | `>=4.6.0 <5.0.0` | Required |

## Quick start

```ts
import { defineEntity, field } from "@nexload-sdk/payload-schema";
import { payloadFields } from "@nexload-sdk/payload-schema/payload";

export const productEntity = defineEntity({
  name: "Product",
  fields: {
    title: field.text({ required: true, trim: true }),
    slug: field.slug({ required: true }),
    inventory: field.number({ integer: true, safe: true, defaultValue: 0 }),
  },
});

// Node / Payload config only:
export const Products = {
  slug: "products",
  fields: payloadFields(productEntity).all(),
};

// Browser or server Zod schema:
export const createProductSchema = productEntity.schema(({ pick }) =>
  pick(["title", "slug", "inventory"], { optional: "auto" }),
);
```

## Usage

### Deriving Zod schemas

`entity.schema(({ pick, fields }) => ...)` can return any Zod schema. Import Zod yourself when you need it:

```ts
import * as z from "zod";

export const productCardSchema = productEntity.schema(({ fields }) =>
  z.object({ title: fields.title, slug: fields.slug }),
);
```

Use the namespace import (`import * as z`) in every file that a browser bundle reaches, also in your application. One `import { z } from "zod"` in the bundle keeps all of Zod in it, with the messages of every language. The root entry with an entity takes about 34 KB with gzip, and about 98 KB with one such import (esbuild, minified, Zod 4.6.7).

`z.input` and `z.output` of a derived schema are both typed, so a form or a client of `@nexload-sdk/payload-operations` sees a value of the wrong type at compile time. A relationship takes the input of its ID schema. A `field.native()` has the types of the schema that you give it: a schema annotated as `z.ZodType<string>` has the input `unknown`, so write `z.ZodType<string, string>`.

With `{ optional: "auto" }`, `pick()` marks fields without `required: true` as optional; an explicit `required` array still takes precedence.

### Blocks, groups, and arrays

`field.blocks()` defines discriminated block containers with per-block schemas and child validation hooks:

```ts
import { field } from "@nexload-sdk/payload-schema";

const content = field.blocks({
  blocks: {
    hero: {
      fields: {
        heading: field.text({ required: true }),
        subheading: field.text({ nullable: true }),
      },
    },
    quote: {
      fields: {
        text: field.textarea({ required: true }),
        author: field.text({ required: true }),
      },
    },
  },
  minRows: 1,
  maxRows: 10,
  required: true,
});
```

`minRows` and `maxRows` are part of the derived schema. As in Payload, a field without `required: true` accepts an empty list whatever `minRows` is.

Block rows form an array discriminated by `blockType`; they also accept Payload-managed `id` (string) and `blockName` (string or null).

Inside `field.group`, `field.array`, and `field.blocks`, non-required child fields are automatically `nullable().optional()` in the canonical schema so stored documents with `null` or omitted optional keys pass. Required children remain required and non-nullable.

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

The [guide](https://gecut.github.io/nexload-sdk/packages/payload-schema/guides/) shows a group and a block.

### Native escape hatch

```ts
import { field } from "@nexload-sdk/payload-schema";
import * as z from "zod";

const location = field.native({
  payload: { type: "point" },
  schema: z.tuple([z.number(), z.number()]),
});
```

A native data field without a schema compiles for Payload but cannot be used in canonical schema derivation. Keep layout fields directly in collection configuration.

### Compiling subsets in Payload

`payloadFields(entity)` exposes `.all()`, `.field(key)`, and `.pick(keys)`, each returning fresh Payload field containers.

The compiler rejects non-entities with `PayloadSchemaError` (`INVALID_ENTITY`).

### How a write is checked

A compiled field with a canonical schema checks each write, from the Admin, REST or the Local API:

1. A `beforeValidate` hook, after your own, normalizes a value that fits the schema. It leaves a wrong value as it is.
2. `validate` reports the wrong value, then asks your own `validate` or the one of Payload. Payload collects all wrong fields into one `ValidationError` (400) with their labels.
3. A last `beforeChange` hook refuses a wrong value that `validate` may not report. See the table below.

An error has one entry for each field. Its message holds the first three issues, each with its path inside the value. Zod writes these messages in the language of its global configuration: call `z.config()` once in the application. This does not change the fixed English messages of `field.date()`: `Date is before minimum`, `Date is after maximum` and, for an invalid `Date` object, `Invalid date`. For a bound in your own words, leave out `minimum` or `maximum` and write the rule in `schema`:

```ts
const from = "2026-01-01T00:00:00.000Z"; // the value is UTC in this form when the rule runs

const startsAt = field.date({
  schema: (date) => date.refine((value) => value >= from, "تاریخ باید از ۲۰۲۶ به بعد باشد"),
});
```

Give your own rule to the factory, and it is reported with the other fields. A rule about the value alone belongs in `schema`. It is then part of the derived schemas too, and Payload keeps its own checks:

```ts
const code = field.text({
  required: true,
  trim: true,
  pattern: /^\d{10}$/u,
  schema: (text) => text.refine((value) => value !== "0000000000", "Choose another code."),
});
```

A rule that needs the request, or a field without a `schema` option, takes `payload.validate`. It gets the normalized value when the canonical check passes, and also `null` or `undefined` when there is no value.

> [!WARNING]
> As in Payload, a `validate` of your own replaces the one of Payload, with the check for `required`. With `required: true`, a missing value is then stored without an error. The `filterOptions` of a `select`, `relationship`, `upload` or `blocks` field, and the check of the editor of a rich text, are not asked either. Call the function of Payload for the rest:

```ts
import type { TextFieldSingleValidation } from "payload";
import { text } from "payload/shared";

const isFreeCode: TextFieldSingleValidation = (value, options) =>
  value === "0000000000" ? "Choose another code." : text(value, options);

const code = field.text({ required: true, trim: true, payload: { validate: isFreeCode } });
```

| Case | What happens to a wrong value |
| --- | --- |
| Draft | Stored, as with native fields, unless `versions.drafts.validate` is on. Publishing refuses it. Code that reads drafts must accept unfinished values. |
| `validate` replaced on the compiled field | Refused alone, not together with the other fields, also when yours calls the compiled one. |
| `admin.condition` on the field or on a container around it | Refused alone, whether the condition shows the field or hides it. |
| Field in a block of a rich text | Refused alone. |
| A `group` value that is not an object | Refused alone, also in a draft. |
| Move to the trash, or back | A stored value that the write does not change is allowed. |

A field that is refused alone has the label of the field without its containers, `D` and not `Group > D`. A stored wrong value in such a field does not block a write that leaves a draft behind.

### Stored values

Payload sends the stored value of a field through the same steps when an update does not touch the field. So:

- A transform in `schema` must be idempotent: a second run must not change its result, and the schema must accept it.
- A tighter rule refuses every later update of a document that breaks it, as with a native field. Migrate the data before you tighten a rule.

## API

### Root entry (`@nexload-sdk/payload-schema`)

| Export | Kind | Summary |
| --- | --- | --- |
| `defineEntity` | `function` | Creates an entity definition with `name`, `idSchema`, `fields`, `schema()`, and `inspect()` |
| `field` | `const` | Frozen factory object: `text`, `textarea`, `slug`, `number`, `money`, `boolean`, `date`, `select`, `relationship`, `upload`, `group`, `array`, `blocks`, `richText`, `native` |
| `defaultIdSchema` | `const` | Default ID schema used for relationships |
| `PayloadSchemaError` | `class` | Structured error with `code`, `phase`, and `data` |
| `isPayloadSchemaError` | `function` | Type guard for `PayloadSchemaError` |
| `EntityDefinition`, `*FieldOptions`, `PayloadSchemaError*` | `type` | Entity, field option, and error types |
| `FieldDefinition`, `RelationshipFieldDefinition`, `GroupFieldDefinition`, `ArrayFieldDefinition`, `BlocksFieldDefinition`, `ZodObjectForPickedFields` | `type` | Types of the definitions and derived schemas, for a project that writes declarations |

### Payload subpath (`@nexload-sdk/payload-schema/payload`)

| Export | Kind | Summary |
| --- | --- | --- |
| `payloadFields` | `function` | Compiles an `EntityDefinition` into Payload fields with hooks and a `validate` (Node-only) |
| `EntityPayloadFacade` | `type` | Return interface (`all()`, `field(key)`, `pick(keys)`) |

## Configuration

Field factories accept options including `required`, `nullable`, `defaultValue`, `dynamicDefaultValue`, and `payload` (extra Payload field properties). `text`, `textarea`, `slug`, `number`, `money`, `boolean`, and `date` accept a `schema: (schema) => schema` customizer. `select`, `relationship`, `upload`, and composite fields (`group`, `array`, `blocks`) do not take `schema`. `richText` requires a Zod `schema`; `native` takes an optional Zod `schema` and has no `required` or `nullable` option. `defaultValue` validates at `defineEntity` time; neither `defaultValue` nor `dynamicDefaultValue` adds Zod `.default()` to derived schemas, and providing both is invalid. The canonical `defaultValue` result is passed to Payload; `dynamicDefaultValue` is forwarded opaquely as a native Payload function. Direct `payload.defaultValue` is reserved.

`relationshipIdSchema` of `defineEntity` sets the ID schema of every relationship and upload without its own `idSchema`, also inside `group`, `array` and `blocks`, in the types too.

`inspect()` describes the fields. A container has its fields in `nested`, and a blocks field has them in `blocks`, by block slug.

## Runtime and compatibility

- **Module format:** ESM-only (`type: "module"`).
- **Root entry:** Universal (Browser, Edge, Bun, Node.js).
- **Payload subpath (`./payload`):** Node.js `^22.23.5 || ^24.22.3 || >=26.13.1` for a Payload config only.
- **Peers:** `payload >=3.95.0 <4.0.0`, `zod >=4.6.0 <5.0.0`.

## Caveats

> [!WARNING]
> Calling `pick(keys)` without an `optional` option makes every picked key required in the derived schema by default.

> [!WARNING]
> Child fields inside `field.blocks()` cannot be named `id`, `blockName`, or `blockType`; configuring them throws `PayloadSchemaError` (`INVALID_FIELD_CONFIGURATION`) at definition time.

> [!WARNING]
> In a draft, a value that the column cannot hold is not refused at its path. A date that is no date fails in the database adapter without a 400, but Postgres stores a word that it knows, such as `tomorrow`, as that date. An unknown `select` value fails the same way on Postgres, and a text in a number field is stored as `null`. A native field does the same. `versions: { drafts: { validate: true } }` refuses such a value at its path.

> [!NOTE]
> `null` and `undefined` skip the canonical check, so Payload's required check handles missing values with its own message, unless a `payload.validate` of your own replaces it. An optional text, textarea, slug or date that is empty or blank is stored as `null`. Rows from version 3 can still hold `""` until the next write of the document. A derived schema does not accept `""` where a rule forbids it.

> [!NOTE]
> The length of a text counts UTF-16 units, as Payload does, so most emoji count as two or more. A datetime needs seconds and a timezone: `2026-01-01T10:00:00Z`.

> [!NOTE]
> `field.blocks()` does not take `payload.blockReferences`. Use `field.native({ payload: { type: "blocks", blockReferences, blocks: [] } })` for shared blocks.

> [!NOTE]
> Entities, fields and errors of a second installed copy of the same major version are accepted. An entity of another major version is refused, so update every package that defines or compiles entities together.

> [!NOTE]
> Custom transforms inside `options.schema(...)` are not codec-safe for `z.encode`; use `.refine()` or `.overwrite()` when schemas are used in `@nexload-sdk/payload-operations` outputs.

## Migration

### From 3.x to 4.0

- Import Zod yourself with `import * as z from "zod"`. `schema()` no longer passes `z`.
- Remove code that wraps the compiled hooks to add labels or translations. Payload adds the labels, and `z.config()` sets the language, except for the bounds of a date: see [How a write is checked](#how-a-write-is-checked).
- Move a `validate` that you set on a compiled field into the factory: into `schema` for a rule about the value alone, else into `payload.validate`. The latter still replaces Payload's own checks, `required` included.
- Send seconds in every datetime: `2026-01-01T10:00Z` is refused now, also as `minimum`, `maximum` or `defaultValue`.
- Accept unfinished values where you read drafts, or set `versions: { drafts: { validate: true } }`.
- Accept `null` next to `""` where you look for an emptied text, slug or date.
- Set `required: true` on an `array` or `blocks` field that must not be empty, and remove empty static defaults of slugs.
- Fix the new type errors where `z.input` of a derived schema gets a value of the wrong type. It was `unknown` before.
- Update every package that defines or compiles entities together, and `payload-fields` to 5.

The [migration guide](https://gecut.github.io/nexload-sdk/packages/payload-schema/guides/) has each change with an example.

### From 2.x to 3.0

- Replace `entity.payload.*` with `payloadFields(entity).*` imported from `@nexload-sdk/payload-schema/payload`.
- Upgrade `zod` to `>=4.1.0 <5.0.0`.
- Review `group`, `array`, and `blocks` schemas: non-required children are now `nullable().optional()`.
- Rename any block child fields named `id`, `blockName`, or `blockType`.
- The runtime `field.date()` hook accepts valid `Date` instances and normalizes them to ISO 8601 strings. Derived and canonical schemas remain strict ISO strings and reject `Date` objects. `null` passes through hooks unchanged.

## Related packages

- [payload-fields](../payload-fields/README.md) — Exposes `./schema` (`schemaFields`) built on `field.native()`
- [payload-operations](../payload-operations/README.md) — Uses codec-safe Zod schemas for typed RPC contracts
- [payload-editor](../payload-editor/README.md) — Lexical editor presets for `field.richText()`

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/payload-schema/skills/`:

- `payload-schema-use` — `skills/payload-schema-use/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
