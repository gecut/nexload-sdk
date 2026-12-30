---
name: payload-schema-use
description: "Use for consumer work with @nexload-sdk/payload-schema: defining entities, built-in factories versus field.native, canonical input schemas, compiling fields with payloadFields from @nexload-sdk/payload-schema/payload, collection integration, null, draft and Date semantics, or validation failures. Internals: payload-schema-develop."
metadata:
  package: "@nexload-sdk/payload-schema"
  audience: consumer
---

# Payload Schema Use

## Purpose

Reuse intrinsic field contracts across Payload writes and application schemas while leaving persistence types, collection lifecycle, access, layout, and business rules with their existing owners.

## Trigger boundary

- Use for consumer entities, `defineEntity`, `field.*`, static/dynamic defaults, canonical schema derivation, `pick` with `optional: "auto"`, `payloadFields` compilation, `field.blocks`, native-field selection, migration, projections, and compiled-field integration.
- Keep generic collection design, access, hooks, tabs, adapters, storage, and unrelated Zod schemas with Payload or the application.
- Route factory, IR, compiler, adapter, error, package compatibility, or release changes to `payload-schema-develop`.

## Source of truth

Prefer the installed package's exports and declarations, target package README, and canonical docs. The root export `@nexload-sdk/payload-schema` is pure and browser-safe; Payload field compilation is exported exclusively from `@nexload-sdk/payload-schema/payload` (`payloadFields`). Inside this monorepo, source and public tests outrank prose. Payload-generated types remain authoritative for stored documents.

## Required inspection

- In this repository, inspect package exports, relevant option types, entity/compiler behavior, public tests, and the consuming collection.
- In an external consumer, inspect package exports/declarations, README/docs, collection fields/hooks/layout, and exact installed Payload/Zod versions; do not assume monorepo source exists.
- Read only the routed reference needed for the task.

## Decision flow

1. Separate intrinsic value rules from cross-field, request, database, access, workflow, and output concerns.
2. Use the built-in factory only when its canonical value shape matches the domain. Use `field.blocks` for polymorphic block containers.
3. Use `field.native` for unsupported data fields; attach a sync schema only when the field belongs in consumer contracts.
4. Keep layout fields directly in Payload and compose ordered compiled fields from `payloadFields(entity).pick(...)` inside them.
5. Give a rule of your own to the factory: as a `.refine()` in `schema` when it needs only the value, else as `payload.validate`. The latter replaces the check of Payload, `required` included, so call that function for the rest. Do not set `validate` or wrap the hooks on the compiled field.
6. Derive small named schemas with strict `pick` (using `{ optional: "auto" }` when non-required fields should be optional) or arbitrary Zod composition. Import Zod with `import * as z from "zod"`; `schema()` passes only `fields` and `pick`.

## Implementation workflow

1. Preserve collection slug, field names, hooks, access, versions, upload settings, localization, layout, and generated types.
2. Define cohesive field groups in `defineEntity` via the pure root API.
3. Compile with `payloadFields(entity).all()`, `.field(key)`, or caller-ordered `payloadFields(entity).pick(keys)` from `@nexload-sdk/payload-schema/payload`.
4. Replace only duplicated intrinsic constraints and normalization.
5. Verify direct parsing and a real Payload Local API write.
6. Report remaining application-owned validation and populated-output work.

## Invariants

- Root entry `@nexload-sdk/payload-schema` is pure and browser-safe; Payload compilation requires `@nexload-sdk/payload-schema/payload`.
- `payloadFields` rejects non-entities with `PayloadSchemaError` (`INVALID_ENTITY`).
- `required` controls Payload presence; `nullable` controls canonical schema `null`.
- `null` and `undefined` skip the canonical check: optional fields clear cleanly with `null`, while required fields fail Payload's required check, unless a `payload.validate` replaces it. An optional text, textarea, slug or date that is empty or blank is stored as `null`.
- A hook normalizes, and `validate` reports a wrong value, so Payload lists all wrong fields in one error with their labels.
- A field with an `admin.condition` on itself or around it, a field in a block of a rich text, and a field with a replaced `validate` are still checked, but refused alone.
- A draft stores wrong values unless `versions.drafts.validate` is on; publishing refuses them. Code that reads drafts accepts unfinished values.
- Payload checks stored values with every update: a transform is idempotent, and a tighter rule needs a data migration.
- `minRows` and `maxRows` are part of derived schemas; `[]` passes `minRows` unless `required: true`. Text length counts UTF-16 units.
- In a browser bundle one `import { z } from "zod"` keeps all of Zod; use the namespace import in every file that the browser loads.
- `field.date` runtime hook accepts valid JavaScript `Date` instances and converts them to ISO strings; canonical and derived schemas remain strict ISO strings.
- Built-in normalizations use `.overwrite()`, making derived schemas codec-safe for `z.encode`.
- Static `defaultValue` is parsed at definition; `dynamicDefaultValue` is forwarded opaquely; neither adds Zod `.default()`.
- Canonical relationship/upload values contain IDs or polymorphic references, never populated documents.
- Group/array/blocks schemas are strict and unavailable when any data descendant lacks a schema.
- Non-required child fields inside group/array/blocks are optional and nullable (`child.schema.nullable().optional()`).
- `z.input` and `z.output` of derived schemas are both typed; a relationship takes the input of its ID schema.
- Array item schemas exclude Payload row metadata, so an output schema or a form that meets stored rows extends the row with `id`, and each nested array too, also in a group or block, with its parent schema rebuilt; but field.blocks() member schemas accept optional id (string) and blockName (string | null); block child fields cannot be named id, blockName, or blockType.
- Entities and fields of another major version of the package are refused; those of a second installed copy of the same version are accepted.
- Entity APIs do not create collections, persistence types, CRUD contracts, access rules, or layout.

## Security and edge cases

Keep secrets, request-dependent checks, database calls, authorization, and async refinements outside canonical fields. Treat `SCHEMA_UNAVAILABLE` as a contract failure with phase, reason, and blocking path; never silently omit the field. Validate populated external output separately. Custom transforms in `options.schema(...)` are not codec-safe and will fail `z.encode`. `beforeValidate` and `beforeChange` hooks can see a wrong value, as with native fields; do not rely on a checked value there.

## Verification

Run direct schema and consumer type tests, real Local API create/update coverage, and packed-consumer smoke when exports or installation change. Confirm exact Payload-family versions rather than treating a current-version smoke as a compatibility matrix.

## Reference routing

- Read [consumer contract](references/consumer-contract.md) for ownership, defaults, `payloadFields`, validation of writes, drafts, picker/error behavior, and public API examples.
- Read [field selection](references/field-selection.md) for canonical shapes, relationship/native/container decisions, blocks, and row metadata.
- Read [integration checklist](references/integration-checklist.md) for migration, diagnosis, environment-specific inspection, and verification commands.

## Handoff requirements

Report the entity and collection seams changed, canonical shapes affected, default/native decisions, exact versions and commands tested, any unavailable schema path, and remaining migration or populated-output risk.
