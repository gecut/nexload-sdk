# Schema Unit (payload-schema, payload-editor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Canonical fields that report every wrong value the way Payload does, with a small browser bundle, correct derived schemas, and an editor that refuses an undefined preset and takes translations.

**Architecture:** The `beforeValidate` hook only normalizes. A composed `validate` on each compiled field reports canonical errors, so Payload collects them, adds labels and translations, and applies its own draft rule. A small `beforeChange` guard covers the two cases in which Payload does not call that `validate`. Schemas are built once, from one `z.string()` or `z.number()` with checks.

**Tech Stack:** TypeScript 6.0.3, Payload 3.97.0 (floor 3.95.0), Zod 4.6.7, `node:test`, esbuild 0.28.2, SQLite and Postgres adapters.

**Spec:** `docs/superpowers/specs/2026-12-30-next-major-design.md` (sections 4, 5 "payload-schema" and "payload-editor", 6, 7, 8)

## Global Constraints

- Work only in `/home/user/wt/schema` on `unit/schema`. Change only `packages/payload-schema`, `packages/payload-editor`, their guides, docs pages and skills, and `.changeset`. `payload-fields` is not ours: keep it building and passing without an edit.
- Peers: `payload`, `@payloadcms/*` `>=3.95.0 <4.0.0`; `zod` `>=4.6.0 <5.0.0`. ESM only. Relative imports in `src` carry `.js`.
- Runtime brands use `Symbol.for`. Only `src/payload/**` may import `payload` as a value.
- R5: a failed result is never reported as success. R6: an error or log never holds a stored value on its own account. R8: this unit adds no column and no index.
- Every fix has a test that failed first. Never skip, weaken or delete a test. A test that pins "the hook throws" is rewritten to pin the same promise ("the write is refused at this path") through a real write.
- Before a log call or catch block, load `skills/logger/SKILL.md`. No task here needs a new one.
- `H=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy` goes before each turbo, tsc, eslint, suite or docs command, never nested, with a long timeout. Turbo gets `--concurrency=2`. `T="$H pnpm exec turbo run"`, `S="--filter=@nexload-sdk/payload-schema --concurrency=2"`, `E="--filter=@nexload-sdk/payload-editor --concurrency=2"`.
- Postgres: `PAYLOAD_SCHEMA_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_schema`.
- Do not commit `apps/docs/src/generated` or `apps/docs/public`. No push, no publish, no version or CHANGELOG edit. Stop only processes you started.
- Public repository: state behaviour, no names of real shops, people or hosts. Plain, short English.
- Conventional Commits with only the paths of the task. Each message ends with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`

## Review Focus

1. A host replaces `validate` on a compiled field: the canonical rule still holds (Task 5).
2. An unfinished draft is published with `update({ data: { _status: "published" } })` alone: refused (Task 6).
3. The admin form asks `validate` while someone types, with a row count instead of rows or with `""`: no false error (Task 5).
4. A localized field is written with `locale: "all"`: each locale is normalized and checked (Task 5).
5. A document with a value that breaks a newer rule goes to the trash: allowed, as with native fields (Task 6).

## Findings and tasks

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| schema-1 date throws | 2 | schema-9 clearing an optional field | 2 |
| schema-2 stored values on partial update | 6, 9 | schema-10 empty slug | 2 |
| schema-3 drafts | 5, 6 | schema-12 `inspect()` and blocks | 3 |
| schema-4 only the first field | 5, 6 | schema-13 nested relationship types | 4 |
| schema-5 translator and label | 5 | schema-14 frozen options | 3 |
| schema-6 browser bundle | 1 | schema-15, schema-16 editor | 8 |
| schema-7 double build | 2, 3 | schema-17 old docs | 9 |
| schema-8 row bounds | 3 | critic-schema-editor-local-brands | 7 |

**Deferred:** none. Two suggestions are not taken, with the reason:

- *Skip the canonical check for stored values (first fix of schema-2).* The verifier showed that it lets a stored invalid draft be published. Payload itself passes stored values to `beforeValidate` and validates every field on an update, so a native field with a tighter rule refuses the same write. Task 6 pins this, Task 9 documents the two rules: a transform is idempotent, and a tighter rule needs a data migration.
- *Leave out the `lexical` option (correction of schema-16).* The design asks for the editor config, so Task 8 passes it through.

**Status:** all nine tasks and the final review are done. Every finding above is fixed with a test, except the two suggestions that are not taken. Known limits, documented where they affect a user:

- A required `array` or `blocks` field without `minRows`: the derived schema accepts `[]`, Payload does not.
- A field with a condition or a replaced `validate`, and a field in a block of a rich text, is refused alone.
- The words of an editor are shared by the whole config, and the last resolved editor wins.
- The canonical messages have one language for the process, not one for each request.
- A `relationshipIdSchema` with exactly the type of the default one replaces an ID schema that is already bound at run time, but not in the types.

## Facts checked during planning

- Minified root entry (esbuild 0.28.2, Zod 4.6.7): 474,134 bytes, 98,204 gzip, 263,831 of it locales. With `import * as z` and no `z` in the context: 118,589 bytes, 33,729 gzip, 2,688 locales. The namespace import alone gains nothing.
- Payload order of a write: field `beforeValidate`, collection `beforeValidate`, collection `beforeChange`, then per field `beforeChange` hooks and `validate`. `validate` results are collected into one translated error with label paths. It is not called for a draft without `drafts.validate`, for a field hidden by its own or a parent's `admin.condition`, and for fields that a trash operation does not submit.
- Payload fills a missing `validate` with `validations[type]`, exported by `payload`. When we set `validate`, we must call that default ourselves.
- Payload turns a `group` value that is not an object into `{}` after our hook, so a wrong group must be refused in the hook.
- `beforeValidateTraverseFields` and `beforeChangeTraverseFields`, exported by `payload`, run after `buildConfig` without a database. A test can use them for a real write.
- Payload 3.95.0, the peer floor, has the same order, trash rule, shape check and exports.
- `z.number()` refuses `Infinity` itself with `Invalid input: expected number, received Infinity`; the extra finite check never runs.
- Payload refuses a field with both `blocks` and `blockReferences`.
- Baseline of `tests/types`: 372,658 instantiations, 118,973 types.

## File structure

`packages/payload-schema/src`:

- `internal/text-schema.ts` (new): text and slug schemas. `internal/length-check.ts` (new): UTF-16 and row bounds.
- `internal/brands.ts` (new): the `Symbol.for` keys.
- `payload/canonical-hook.ts`: normalize only. `payload/canonical-validate.ts` (new): composed `validate`. `payload/canonical-guard.ts` (new): `beforeChange` guard. `payload/canonical-issues.ts` (new): messages, label.
- `tests/fixtures/write.mjs` (new): a write through Payload's field pipeline. `tests/fixtures/cases.mjs` (new): the cases that both databases run.

---

### Task 1: Zod as a namespace, no `z` in `schema()`

**Files:**
- Modify: every file in `packages/payload-schema/src` that imports `zod`; `src/core/types.ts` (`EntitySchemaContext`); `src/entity/define-entity.ts` (`context`)
- Test: `tests/unit/entry-points.test.mjs`, `tests/types/public-api.ts`, `tests/fixtures/choobinooo.mjs` (import `z` instead of the context)

**Interfaces:**
- Produces: `EntitySchemaContext<TFields>` is exactly `{ readonly fields; readonly pick }`. Later tasks write `import * as z from "zod"` or `import type * as z from "zod"`.

- [ ] **Step 1: Write the failing tests**

```js
test("the browser bundle leaves out the parts of Zod that nobody uses", async () => {
  // esbuild: entry dist/index.js, platform browser, format esm, minify, metafile, write false
  assert.ok(localeBytes <= 4_096, `${localeBytes} bytes of locales`); // sum of bytesInOutput of inputs with "/locales/"
  assert.ok(gzipBytes <= 40_000, `${gzipBytes} bytes gzip`);          // gzipSync(level 9)
});
test("the schema context holds only fields and pick", () => {
  assert.deepEqual(Object.keys(contextOf(createEntity())).sort(), ["fields", "pick"]);
});
```

Types: `// @ts-expect-error the context has no z` above `entity.schema(({ z }) => z.string())`.

- [ ] **Step 2: Run** `$T test test:types $S`. Expected: FAIL (about 98 KB gzip; keys `fields, pick, z`).
- [ ] **Step 3: Implement.** Replace each `import { z } from "zod"` by the namespace form and remove `z` from the context and its type. Nothing may store or export the namespace object.
- [ ] **Step 4: Run** `$T test test:types lint $S` and `$T test --filter=@nexload-sdk/payload-fields --concurrency=2`. Expected: PASS. Note the measured sizes for the changeset.
- [ ] **Step 5: Commit** `feat(payload-schema)!: import Zod as a namespace and drop it from the schema context`

---

### Task 2: Correct text, slug, date and number schemas

Findings schema-1, schema-9, schema-10, the scalar half of schema-7, and the UTF-16 rule of the design.

**Files:**
- Create: `src/internal/length-check.ts`, `src/internal/text-schema.ts`, `tests/fixtures/write.mjs`
- Modify: `src/fields/index.ts`, `src/internal/field-definition.ts`, `src/payload/canonical-hook.ts`
- Test: `tests/unit/scalars.test.mjs`, `tests/unit/codec-safety.test.mjs`, new `tests/unit/clearing.test.mjs`

**Interfaces:**
- Produces:
  - `lengthCheck(origin: "string" | "array", bounds: { minimum?: number; maximum?: number; allowEmpty?: boolean }): z.core.$ZodCheck<string | readonly unknown[]>` compares `value.length`, pushes `too_small` or `too_big` issues (`origin`, `minimum` or `maximum`, `inclusive: true`, `input`, `continue: true`), and in `_zod.onattach` sets `bag.minimum` and `bag.maximum`, so `z.toJSONSchema` keeps the bounds. With `allowEmpty`, length 0 passes and `bag.minimum` is not set.
  - `buildTextSchema(options, slug)` and `normalizeSlug(value: string): string` in `text-schema.ts`.
  - `FieldSeed.isEmpty?: (value: string) => boolean`, set only when `required !== true`: text, textarea and date use `value.trim() === ""`, slug uses `normalizeSlug(value) === ""`.
  - `writeDocument({ fields, data, doc = {}, operation = "create", drafts, draft = false, language = "en", locale = null, localization }): Promise<data>` in `write.mjs`. It calls `buildConfig` with one collection `docs`, then the two traverse functions of `payload` with `t = (key) => \`${language}:${key}\``, `i18n = { language, fallbackLanguage: "en", t }`, skips validation as Payload does (`draft && !drafts?.validate`, and then `data._status = "draft"`), and throws `new ValidationError({ collection, errors, req }, t)` when errors were collected.

- [ ] **Step 1: Write the failing tests**

```js
for (const value of ["garbage", "", "2026-01-01"]) // field.date(), nullable, with minimum and maximum, through pick()
  assert.deepEqual(issuesOf(schema, value).map(({ code, format }) => [code, format]), [["invalid_format", "datetime"]]);
await assert.rejects(writeDocument({ fields: compiled({ at: field.date() }), data: { at: "garbage" } }),
  (error) => error.name === "ValidationError" && error.status === 400 && error.data.errors[0].path === "at");

// length counts UTF-16 units
assert.equal(field.text({ maxLength: 5 }).schema.safeParse("😀😀😀").success, false); // 6 units, 3 code points
assert.equal(field.text({ minLength: 5 }).schema.safeParse("😀😀😀").success, true);
assert.deepEqual(z.toJSONSchema(field.text({ minLength: 2, maxLength: 5 }).schema), { …, type: "string", minLength: 2, maxLength: 5 });

// one schema, no pipe
assert.equal(field.text({ trim: true, minLength: 2 }).schema.type, "string");
assert.equal(messageOf(field.number().schema, Infinity), "Invalid input: expected number, received Infinity");
assert.equal(field.number({ safe: true }).schema.safeParse(2 ** 60).success, false);

// clearing: text with pattern, text with minLength, textarea, slug, date; each optional, with and without nullable
for (const empty of ["", "   "]) assert.equal((await update({ code: "0123456789" }, { code: empty })).code, null);
assert.equal((await writeDocument({ fields: compiled({ handle: field.slug() }), data: { handle: "---" } })).handle, null);
// the derived schema stays strict: "" is refused by field.text({ nullable: true, pattern: /^\d{10}$/ }).schema
// a required field keeps "" and Payload answers "en:validation:required"

// slug: "---", "  " and "" are refused with too_small, minimum 1, for required, optional and nullable
```

- [ ] **Step 2: Run** `$T test $S`. Expected: FAIL (`RangeError`, code points counted, `""` refused or stored, `"---"` accepted).
- [ ] **Step 3: Implement.**
  - Text: one `z.string().check(…)` with, in order, `z.overwrite` steps, `lengthCheck("string", …)`, `z.regex(pattern)`. Slug: the overwrite is `normalizeSlug`, the minimum is `Math.max(1, minLength ?? 1)`; `payloadCore.minLength` stays what the caller gave.
  - Number: one `z.number().check(…)` with `z.int()` for `integer`, `safe` or money, then `z.gte`, `z.lte`, `z.multipleOf`. Drop the finite check.
  - Date: the overwrite returns `value` when `Date.parse(value)` is `NaN`; the two bound refinements return `true` on `NaN`.
  - Hook: before parsing, `if (typeof value === "string" && seed.isEmpty?.(value)) return null`.
- [ ] **Step 4: Run** `$T test test:types lint $S` and the unit tests of `payload-fields`. Expected: PASS, and every earlier message assertion unchanged.
- [ ] **Step 5: Commit** `fix(payload-schema)!: correct dates, empty values, slugs and text length`

---

### Task 3: Containers, binding and compiled options

Findings schema-8, schema-12, schema-14, the binding half of schema-7, and the `blockReferences` gap.

**Files:**
- Modify: `src/fields/index.ts` (`array`, `blocks`), `src/internal/blocks-schema.ts`, `src/internal/clone.ts`, `src/entity/define-entity.ts` (`bindSeed`, `createInspection`, `reservedKeys`), `src/core/types.ts`
- Test: `tests/unit/relationships-containers.test.mjs`, `blocks.test.mjs`, `entity-clone.test.mjs`

**Interfaces:**
- Consumes: `lengthCheck`, `writeDocument` from Task 2.
- Produces: array seeds carry `minRows` and `maxRows` as block seeds do. `EntityInspectionField.blocks?: Record<string, EntityInspectionFieldMap>` by block slug. `BlocksFieldOptions["payload"]` also omits `blockReferences`.

- [ ] **Step 1: Write the failing tests**

```js
// for field.array and field.blocks, each through field.schema, entity.fields.x.schema and pick()
// { minRows: 2, maxRows: 3 }: 1 row -> too_small, 4 rows -> too_big, 2 rows ok; [] ok when optional, too_small when required
// writeDocument gives the same answers
assert.ok(field.array({ minRows: 2, fields }).schema.element);
assert.throws(() => defineEntity({ …, rows: field.array({ required: true, minRows: 2, defaultValue: [], fields }) }), isCode("INVALID_DEFAULT_VALUE"));

// reuse: relationship, group, array and blocks, no relationshipIdSchema
assert.equal(entity.fields.layout.schema, definition.schema);
// with relationshipIdSchema: z.uuid(), a relationship in a group, an array and a block refuses 1

assert.deepEqual(entity.inspect().fields.layout.blocks.hero.title, { kind: "text", payloadType: "text", requiredInPayload: true, nullableInSchema: false, hasSchema: true });
assert.deepEqual(entity.inspect(), JSON.parse(JSON.stringify(entity.inspect())));

// field.text({ payload: Object.freeze({ index: true, admin: Object.freeze({ position: "sidebar" }) }) })
compiled.index = false; compiled.admin.position = undefined; delete compiled.index; // no throw; the source is unchanged

assert.throws(() => defineEntity({ …, layout: field.blocks({ blocks, payload: { blockReferences: ["hero"] } }) }),
  (error) => isPayloadSchemaError(error, "RESERVED_PAYLOAD_OPTION") && error.data.option === "blockReferences");
// field.native({ payload: { type: "blocks", blockReferences: ["hero"], blocks: [] } }) passes buildConfig({ blocks: [hero], … })
```

- [ ] **Step 2: Run** `$T test $S`. Expected: FAIL in each group.
- [ ] **Step 3: Implement.**
  - `lengthCheck("array", { minimum: minRows, maximum: maxRows, allowEmpty: required !== true })` in the derived schema, the rebuilt schema and the runtime container of both kinds.
  - `bindSeed` keeps `source.schema` and `source.runtimeSchema` of relationships and composites when `relationshipIdSchema === defaultIdSchema`; it still computes full `blockingFieldPath` values.
  - `cloneConfig` sets `writable: true` and `configurable: true` for data descriptors. Accessors stay as they are and are not run.
- [ ] **Step 4: Run** `$T test test:types lint $S`. Expected: PASS. Measure `defineEntity` for 45 generated entities with 12 fields, 3 of them containers, before and after (CPU time and `heapUsed` after `gc()`, six alternating runs), and put both numbers into the report.
- [ ] **Step 5: Commit** `fix(payload-schema)!: apply row bounds in derived schemas and build container schemas once`

---

### Task 4: Nested relationships have the type of `relationshipIdSchema`

Finding schema-13.

**Files:**
- Modify: `src/core/types.ts`, `src/fields/index.ts` (the composite schema types move to `core/types.ts`; return types of `group`, `array`, `blocks`)
- Test: `tests/types/public-api.ts`

**Interfaces:**
- Produces: `GroupFieldDefinition<TFields, TNullable, TRequired>`, `ArrayFieldDefinition<…>` and `BlocksFieldDefinition<TBlocks, TNullable, TRequired>`: the current `FieldDefinition` plus an optional phantom property, as `RelationshipFieldDefinition` has. `BindRelationshipSchemas` recurses through them and returns `TFields` unchanged when `TRelationshipIdSchema` is the default schema.

- [ ] **Step 1: Write the failing type tests**: with `relationshipIdSchema: z.uuid()`, `z.infer` of a relationship inside a group, an array, a block, and a group in an array equals `string` (`string | null | undefined` when optional); a nested field with its own `idSchema: z.number()` stays `number`; without `relationshipIdSchema` it stays `string | number`; assigning `1` to the uuid field is a `@ts-expect-error`.
- [ ] **Step 2: Run** `$T test:types $S`. Expected: FAIL with TS2322 for the nested cases.
- [ ] **Step 3: Implement the types.**
- [ ] **Step 4: Check the cost.** `$H pnpm -C packages/payload-schema exec tsc --project tests/types/tsconfig.json --extendedDiagnostics`, without the new assertions: at most 560,000 instantiations (1.5 times the baseline). If it is more after one round of simplification, revert the recursion, keep the tests for an explicit nested `idSchema`, and let Task 9 document that a nested relationship needs one. Say in the report which way it went.
- [ ] **Step 5: Run** `$T build test test:types lint $S` and `$T build test --filter=@nexload-sdk/payload-fields --concurrency=2`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(payload-schema)!: type nested relationships with the relationship ID schema`

---

### Task 5: Report canonical errors through `validate`

Findings schema-3, schema-4, schema-5.

**Files:**
- Create: `src/payload/canonical-validate.ts`, `src/payload/canonical-guard.ts`, `src/payload/canonical-issues.ts`, `tests/unit/reporting.test.mjs`
- Modify: `src/payload/canonical-hook.ts`, `src/payload/compile-field.ts`
- Test (rewrite the parts that expect a throwing hook, through `writeDocument`, with the same paths and messages): `canonical-hook`, `compiler-adapter`, `blocks`, `scalars`

**Interfaces:**
- Consumes: `FieldSeed.isEmpty`, `writeDocument`.
- Produces:
  - `canonicalValidate(seed: FieldSeed, entity: string, fieldPath: string, own: PropertyDescriptor | undefined): Validate`, marked with the non-enumerable property `Symbol.for("@nexload-sdk/payload-schema/canonical-validate")`; `isCanonicalValidate(value: unknown): boolean`
  - `canonicalGuard(seed: FieldSeed, entity: string, fieldPath: string): FieldHook`
  - `issuesMessage(error: z.ZodError): string`: the first three different issues joined by `"; "`, each with its path in front (`root.children: …`) when the issue lies inside the value
  - `resolveLabel(label: unknown, req: PayloadRequest): string | undefined`: a function gets `{ i18n, t }`; an object gives the panel language, then the fallback language, then its first text; `false` and a missing label give `undefined`
  - `appendCanonicalHook(value, name: "beforeChange" | "beforeValidate", hook)`

**Behaviour**

The hook normalizes. When the value does not parse, it returns the value unchanged. It still throws in two cases: `ASYNC_CANONICAL_SCHEMA_UNSUPPORTED`, and a `group` value that is not an object (a `ValidationError` with label and `req.t`, for drafts too). With `req.locale === "all"`, a localized field and a plain object whose keys are all locale codes, it normalizes each locale.

`validate` asks, in this order. "Own" is the `validate` of the host, read at the call when it is a getter; else `true` for a virtual field; else `validations[type]` of `payload`; else `true`.

| Value | Answer |
| --- | --- |
| `null`, `undefined` | own |
| `seed.isEmpty(value)` | own, with `null` |
| `""`, or a number for `array` and `blocks`, with `event: "onChange"` | own |
| does not parse | `issuesMessage` |
| parses | own, with the parsed value |

The guard is the last `beforeChange` hook of the field. Each field has its own guard. It parses the value, passes `null` and `undefined`, and throws a `ValidationError` with `resolveLabel` and `req.t` when `validate` may not report the wrong value: `validate` was replaced, the field or a container around it has an `admin.condition`, or the field is not below the fields of the collection (a block of a rich text). It never asks a condition, because a hook of another field can have changed its input. It passes everything when `data._status === "draft"`, drafts are on and `drafts.validate` is off for `collection ?? global`. It also passes an unchanged stored value when the write moves the document to the trash or back, or leaves a draft behind.

A field without a canonical schema gets no hook, no guard and keeps its own `validate` by identity.

- [ ] **Step 1: Write the failing tests**

```js
// all fields together, with native ones
await assert.rejects(writeDocument({ language: "fa", fields: compiled({
    a: field.number({ minimum: 1, payload: { label: { en: "Amount", fa: "مبلغ" } } }),
    b: field.text({ pattern: /^\d+$/u, payload: { label: () => "Code" } }),
    c: field.text({ required: true }),
    g: field.group({ payload: { label: "Group" }, fields: { d: field.text({ maxLength: 1 }) } }),
  }), data: { a: 0, b: "x", g: { d: "xy" } } }), (error) => {
  assert.deepEqual(error.data.errors.map(({ path, label }) => [path, label]).sort(), [["a", "مبلغ"], ["b", "Code"], ["c", "C"], ["g.d", "Group > D"]]);
  return error.message.startsWith("fa:error:followingFieldsInvalid");
});
// a label object without the panel language never gives "undefined"

// drafts: { code: "12" } against /^\d{10}$/u
// draft, validate off -> stored as "12"; draft, validate on -> refused; { trim: true } still normalizes a valid draft
// a group sent as "x" in a draft -> refused at "g"

// hosts
// own validate: called with the parsed value, only after the canonical check passes; its text is reported
// { ...compiledField, validate: () => true } with a wrong value -> refused at its path, with its label
// admin.condition () => false on a field, and on a group with a wrong child -> refused at "hidden" and "g.d"; as a draft -> stored
// admin.condition () => false on a group whose required child is null -> accepted
// a getter `validate` in the payload options is not read during compilation

// admin form: validate(value, { event: "onChange", … })
// field.array({ minRows: 1 }) with 2 -> true; optional text with pattern and "" -> true; text { trim, pattern } with " 12 " -> true

// localized native text with schema z.string().trim().min(2), locale "all"
// { fa: " ab ", en: "cd" } -> { fa: "ab", en: "cd" }; { fa: "a", en: "cd" } -> refused at the field

// a rich text schema with a wrong inner node -> one error at "body", message starts with "root"
```

- [ ] **Step 2: Run** `$T test $S`. Expected: FAIL (one error instead of four, English text, drafts refused).
- [ ] **Step 3: Implement** the four files and wire them in `compileField`: `validate`, `hooks.beforeValidate` (last), `hooks.beforeChange` (last). Consumer hooks and their getters keep their place.
- [ ] **Step 4: Rewrite the tests that expect a throwing hook.** `new Date("nope")` still answers `Invalid date`. The two blocks with a child of the same name are refused at `layout.0.text` and `layout.1.text`.
- [ ] **Step 5: Run** `$T test test:types test:sqlite lint $S` and `$T test --filter=@nexload-sdk/payload-fields --concurrency=2`. Expected: PASS, with `payload-fields` unedited.
- [ ] **Step 6: Commit** `feat(payload-schema)!: report all invalid fields together through validate`

---

### Task 6: The same integration cases on SQLite and Postgres

Tests for schema-2, schema-3, schema-4 and the gaps on partial updates, drafts and dynamic defaults.

**Files:**
- Create: `tests/fixtures/cases.mjs`
- Modify: `tests/fixtures/config.mjs`, `tests/fixtures/regression.mjs`, `tests/integration/sqlite.test.mjs`, `tests/integration/postgres.test.mjs`

**Interfaces:**
- Consumes: the behaviour of Tasks 2, 3 and 5.
- Produces: `runSchemaCases({ config, payload, generatedTypesPath, idType }): Promise<void>`. It holds every assertion that one of the two suites has today plus the new ones. `idType` is `"number"` for both adapters. Each suite only boots, calls it, destroys and cleans up; Postgres also drops its schema.

- [ ] **Step 1: Move the cases.** Both suites run: generated types (`Product`, and the `category` relation), normalized create, upload with a file, IDs, the refused gallery row, `runRegressionCases`. Run both; expected: PASS. A difference that shows up now is a finding, not a reason to split the case.
- [ ] **Step 2: Extend the config and write the new cases.** Collections `notes` (`trash: true`, `versions: { drafts: { autosave: true } }`), `strict-notes` (`versions: { drafts: { validate: true } }`), global `banner` (`versions: { drafts: true }`), with `title` (required), `code` (`/^\d{10}$/u`), `at` (date), `rows` (array with `label`), `meta` (group with `note`), `stamp` (native text with the transform `` (v) => v.startsWith("h:") ? v : `h:${v}` ``).

| Case | Expected |
| --- | --- |
| create with `code: "1"` and `title: null` | one error with the paths `title` and `code` |
| `draft: true, autosave: true` with `code: "12"`, collection and global | stored; read back as `"12"` with `draft: true` |
| then `update({ data: { _status: "published" } })` | refused at `code`; the published document is unchanged |
| then the same with `code: "0123456789"` | published |
| the draft write in `strict-notes` | refused at `code` |
| a stored `code` that breaks the rule (written with `payload.db.updateOne`), then `update({ data: { title } })` | refused at `code`, like a native field with a tighter `maxLength` in the same collection |
| the same document, `update({ data: { deletedAt } })` | goes to the trash |
| stored `rows[0].label` or `meta.note` that breaks its rule, unrelated update | refused at `rows.0.label`, `meta.note` |
| `stamp: "a"`, then two unrelated updates | stays `"h:a"` |
| `dynamicDefaultValue: () => new Date(0)`, create without a value | `"1970-01-01T00:00:00.000Z"` |
| `dynamicDefaultValue: () => "garbage"` on a date | refused at that path with status 400 |
| clear `code` with `""`, twice, on a `unique` optional text | `null` in both rows, no conflict |

  With drafts on, an update reads the latest version and not the row. The cases with a stored value and with `unique` therefore use a collection `records` with `trash: true` and without versions.

- [ ] **Step 3: Run** `$T test:sqlite $S`, then `PAYLOAD_SCHEMA_POSTGRES_URL=… $T test:postgres $S`. Expected: PASS with the same number of cases. Prove that the new cases test something: build Task 4's commit into a copy in the scratchpad folder, run the SQLite file there, and list the cases that fail (drafts and two errors at least). Remove the copy.
- [ ] **Step 4: Commit** `test(payload-schema): run the same cases on SQLite and Postgres`

---

### Task 7: Objects of a second installed copy are recognised

Finding critic-schema-editor-local-brands, both packages.

**Files:**
- Create: `packages/payload-schema/src/internal/brands.ts`, `packages/payload-schema/tests/unit/second-copy.test.mjs`, `packages/payload-editor/test/second-copy.test.mjs`
- Modify: `payload-schema`: `src/internal/entity-binding.ts`, `src/internal/field-definition.ts`, `src/core/errors.ts`, `src/payload/canonical-validate.ts`; `payload-editor`: `src/define-editor-preset.ts`, `src/create-editor.ts`, `src/errors.ts`, `src/types.ts`, `src/index.ts`

**Interfaces:**
- Produces: keys `Symbol.for("@nexload-sdk/payload-schema/entity-binding@1")`, `…/field-seed@1`, `…/PayloadSchemaError`, `Symbol.for("@nexload-sdk/payload-editor/preset@1")`, `…/PayloadEditorConfigError`. The number is the format version: raise it when an older copy cannot read the object.
- `isPayloadEditorConfigError(error: unknown, code?: PayloadEditorConfigErrorCode): error is PayloadEditorConfigError`, exported.
- `EditorPreset` is branded with the string key `readonly "~payloadEditorPreset": true` instead of a `unique symbol`, so the types of two copies fit. The key exists only in the type.
- The markers of relationships and containers in the types of `payload-schema` are string keys too (`"~relationship"`, `"~container"`), and `payloadFields` takes an entity without its `schema` method. Without both, TypeScript refuses an entity of another version of the package, or types its relationships as `unknown`. `tests/types/second-copy.ts` pins this with `src` and `dist` as the two copies.
- The error classes keep a normal `instanceof` for their subclasses. The message for a value that is not a field definition ends with the same sentence about the major version.

- [ ] **Step 1: Write the failing tests.** Copy `dist` and `package.json` to `node_modules/.cache/second-copy-<pid>/` of the package, import it from there, remove it in `after`.
  - `payloadFields` of copy A compiles an entity of copy B; `defineEntity` of A accepts a field of B; `isPayloadSchemaError` and `instanceof PayloadSchemaError` of A accept an error of B, with and without a code; a plain `Error` with the same `name` and `code` is refused.
  - The guard of A accepts a `validate` made by B.
  - `createEditor` of A accepts a preset of B; both error checks accept an error of B.
  - Still refused: `{ ...entity }`, `Object.create(entity)`, `{ ...preset }`, `{ features: {} }`.
  - A branded preset with an unknown feature fails with `PAYLOAD_EDITOR_UNKNOWN_FEATURE` at `preset.features.<key>`.
- [ ] **Step 2: Run** `$T test $S` and `$T test $E`. Expected: FAIL with `INVALID_ENTITY`, `Value is not a payload-schema field definition.` and `PAYLOAD_EDITOR_UNKNOWN_PRESET`.
- [ ] **Step 3: Implement** as in `packages/seal/src/core/errors.ts` (`Symbol.hasInstance` plus a non-enumerable brand). Read entity and preset brands with `Object.hasOwn`. Validate the features of every preset object that `createEditor` gets. End the messages of `INVALID_ENTITY` and of the unknown preset object with "An object of another major version of this package is not accepted."
- [ ] **Step 4: Run** build, test, test:types and lint of both packages. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payload-schema,payload-editor): recognise objects of a second installed copy`

---

### Task 8: The editor refuses an undefined preset and takes translations and config

Findings schema-15, schema-16.

**Files:**
- Modify: `packages/payload-editor/src/create-editor.ts`, `src/types.ts`
- Test: `test/errors.test.mjs`, new `test/translations.test.mjs`, `test/types/valid.ts`, `test/types/invalid.ts`

**Interfaces:**
- Produces: `CommonEditorOptions` gets `readonly translations?: LexicalRichTextAdapter["i18n"]` (language, then `lexical`, then the feature key) and `readonly lexical?: LexicalEditorProps["lexical"]`.

- [ ] **Step 1: Write the failing tests**

```js
// code PAYLOAD_EDITOR_DEFINITION_REQUIRED
// { preset: undefined } and { preset: undefined, features: { bold: true } } -> path "preset"
// { features: undefined } and {} -> path "options"
// { preset: "compact", features: undefined } still works

const translations = { en: { lexical: { paragraph: { label: "Body" } } } };
// buildConfig with a root editor and two field editors, all with `translations`:
assert.equal(config.i18n.translations.en.lexical.paragraph.label, "Body");
assert.equal(config.i18n.translations.en.lexical.paragraph.label2, "Normal Text"); // the other words stay
// the last editor without translations: "Paragraph" is back. This pins the limit that the README states.
// without the option the adapter has no `i18n` key

const theme = { paragraph: "wide" };
assert.equal((await resolveEditor(createEditor({ preset: "compact", lexical: { namespace: "docs", theme } }))).editorConfig.lexical.theme.paragraph, "wide");
```

- [ ] **Step 2: Run** `$T test $E`. Expected: FAIL.
- [ ] **Step 3: Implement.** `lexicalEditor({ admin, features, lexical })`. With `translations`, return a provider that awaits the original one and adds `i18n: translations`. Without it, return the original provider.
- [ ] **Step 4: Run** `$T test lint $E`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payload-editor)!: refuse an undefined preset, accept translations and the Lexical config`

---

### Task 9: Documentation, skills and changesets

Finding schema-17 and the documentation half of schema-2.

**Files:**
- Modify: `packages/payload-schema/README.md`, `packages/payload-editor/README.md`, `docs/packages/PAYLOAD-SUITE.md` (our two sections and the preset names in line 13), `docs/packages/OVERVIEW.md` and `docs/architecture/PROJECT-KNOWLEDGE-BASE.md` where they describe these packages, `apps/docs/src/content/docs/packages/payload-schema/*.mdx`, `…/payload-editor/*.mdx`, `skills/payload-schema/{use,develop}/**`, `skills/payload-editor/{core,extensions,presets}/**`
- Create: `.changeset/payload-schema-zod-namespace.md`, `.changeset/payload-schema-validation.md`, `.changeset/payload-schema-fields.md`, `.changeset/payload-editor-definition.md`, all `major`, each naming only its package

- [ ] **Step 1: Correct every statement that is now false.** Search for `z })`, `context.z`, "No inline Admin", "native `validate` remains", "hooks throw", "Not an inline Admin UI", "minimal, standard, rich", "pending", and read each page once against `src`. The foundation removed the "pending" notices from the READMEs; check that none is left in ours. Replace the architecture invariant "Native `validate` remains untouched" with the table of Task 5.
- [ ] **Step 2: Add what is new.**
  - `payload-schema`: import Zod with `import * as z from "zod"` in browser code, also in the application, because one `import { z }` brings all locales back; the measured sizes; how errors are reported, drafts, hidden fields, a replaced `validate`, and `payload.validate` of the factory for a rule of the host; the message language comes from `z.config()` of the host; a transform must be idempotent, and a tighter rule needs a data migration; empty values become `null`; length counts UTF-16 units; datetimes need seconds; optional empty arrays pass `minRows`; `blockReferences` needs `field.native`; `inspect().fields.x.blocks`.
  - `payload-schema`, limits of the reports: a field that has an `admin.condition` on itself or on a container around it, a field in a block of a rich text and a field with a replaced `validate` are refused one at a time, not together with the others, and the label is the one of the field alone (`D`, not `Group > D`). A stored wrong value in such a field does not block a write that leaves a draft behind; publishing refuses it.
  - `payload-schema`, drafts: a value that the column cannot hold is not refused at its path in a draft. A date that is no date fails in the database adapter without a 400, but Postgres stores a word that it knows, such as `tomorrow`, as that date. An unknown `select` value fails the same way on Postgres, and a text in a number field is stored as `null`. A native field does the same. `drafts.validate` refuses such a value at its path. The changeset row about drafts names this too.
  - `payload-editor`: `translations`, with the rule that every editor of one config needs the same value; `lexical`; `isPayloadEditorConfigError`; the undefined preset.
  - Both packages: an entity, field, preset or error of a second installed copy with the same format version is accepted.
- [ ] **Step 3: Write the changesets**, with one before and after for every row:

| Break | Before | After |
| --- | --- | --- |
| Zod in `schema()` | `entity.schema(({ fields, z }) => z.object({ … }))` | `import * as z from "zod"`, `entity.schema(({ fields }) => z.object({ … }))` |
| Where errors appear | the `beforeValidate` hook throws, first field only | `validate` returns a text; Payload reports all fields with labels. Remove code that wraps the hooks to add a label or a translation; change a text with `z.config()` |
| Error entries | one per issue, with a path inside the value | one per field; the inner path is in the message |
| Hooks of the collection | see only checked values | `beforeValidate` and `beforeChange` of the collection can see a wrong value, as with native fields; the write is refused after them |
| Drafts | a wrong value is refused | stored, unless `drafts.validate` is on; publishing refuses it. Code that reads drafts accepts unfinished values |
| Trash | a stored wrong value blocks it | allowed |
| Replaced `validate`, or a condition on the field or around it | the canonical check is separate | still enforced, but reported alone, also when the new `validate` calls the compiled one; give the rule to the factory to report it with the others: as a refinement in `schema`, or as `payload.validate`, which replaces the checks of Payload, `required` included |
| Cleared optional text, textarea, slug, date | `""` stored, or refused by a pattern | `null`; old rows keep `""` until the next write |
| Slug | `"---"` parses to `""` | refused; a static default of `""` fails in `defineEntity` |
| Array bounds | not in the derived schema | in it; a static default outside the bounds fails in `defineEntity` |
| Optional empty `array` or `blocks` with `minRows` | refused | accepted, as in Payload |
| Text length | code points | UTF-16 units |
| Schema class of text | `ZodPipe` | `ZodString` |
| Nested relationship with `relationshipIdSchema` | `string \| number` | the type of the schema (or the documented fallback of Task 4) |
| `payload.blockReferences` in `field.blocks` | Payload fails in `buildConfig` | `RESERVED_PAYLOAD_OPTION` in `defineEntity` |
| Mixed majors | – | an entity of version 3 is not accepted by version 4; update every workspace package together |
| `createEditor({ preset: undefined })` | an empty editor | `PAYLOAD_EDITOR_DEFINITION_REQUIRED` |

  The Zod changeset ends with codemod-like steps:

  1. Find the uses: `rg -nU "\.schema\(\s*\(\{[^}]*\bz\b" --type ts`.
  2. Remove `z` or `z: name` from the parameter.
  3. Add `import * as z from "zod"` when the file has no value import of Zod. With `z: name`, rename `name` to `z` in the factory.
  4. Change `import { z } from "zod"` to the namespace form in every file that a browser bundle reaches.
  5. Run the type check: a forgotten `z` is an error.

  `payload-schema-validation.md` states that no column and no index changes, and that no deploy order is needed.
- [ ] **Step 4: Verify the unit**

Run: `$T build test test:types test:sqlite lint $S`, the same without `test:sqlite` for `$E`, `test:postgres` with its URL, `$T build test test:types --filter=@nexload-sdk/payload-fields --concurrency=2`, `test:consumer` and `test:compat` of both packages, `$H pnpm test:repo`, `pnpm skills:check`, `node scripts/audit-reasoning-skills.mjs`, `$H pnpm --filter docs build`, `pnpm exec changeset status`. Measure the line coverage of both packages with `node --enable-source-maps --test --experimental-test-coverage`: at least 90 % of `src`, or name the lines that a unit test cannot reach. Then `git checkout -- apps/docs/src/generated apps/docs/public`, because the merge regenerates them.
Expected: all green, a clean tree. Report the counts, the bundle sizes and what was not run.

- [ ] **Step 5: Commit** `docs(payload-schema,payload-editor): describe the next major`, `chore(changeset): describe the breaks of payload-schema and payload-editor`

---

## For the other units

- **Changed signatures (`apiForOtherUnits`):** `EntitySchemaContext` has no `z`. `payloadFields(entity)` returns fields that always have `validate` when they have a schema, plus a last `beforeChange` hook. `field.*`, `defineEntity` and `FieldDefinition` keep their parameters. `createEditor` has `translations` and `lexical`; `isPayloadEditorConfigError` is new.
- **payload-fields:** `schemaFields` works unchanged. Its own hooks still throw on their own, before the canonical check, so they are not collected with the others until that unit reports through `validate`. `src/schema/index.ts` and `@nexload-sdk/persian/zod` still use `import { z } from "zod"`, which brings the locales into a browser bundle. Its `ltrText` length counts code points.
