# Fields Unit (payload-fields) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Money, date and slug fields that never store another value than the one a person or a client sent, Admin components that keep the cursor and follow Payload's own layout, lock and drawer rules, and Jalali dates in the list filter and on existing date fields.

**Architecture:** The plugin turns money text into a number or into one refusal word before Payload can cut it. Dates resolve to one instant in the time zone of the field before the check and the save. Admin inputs derive their text from the form value during render; a small draft hook holds the text of the person only while the form value belongs to it. No effect copies state.

**Tech Stack:** TypeScript 6.0.3, Payload 3.97.0 (floor 3.95.0), React 19.3.1 (floor 19.0.9), Zod 4.6.7, `react-day-picker` 10.0.3, `node:test`, esbuild 0.28.2, SQLite and Postgres adapters, Playwright (preinstalled) for the browser proof.

**Spec:** `docs/superpowers/specs/2026-12-30-next-major-design.md` (sections 3, 4, 5 "persian and payload-fields", 6, 7, 8)

## Global Constraints

- Work only in `/home/user/wt/fields` on `unit/fields`. Change only `packages/payload-fields`, its guide text in `docs/packages`, its pages and example in `apps/docs`, `skills/payload-fields`, and `.changeset`. Paths in the tasks are relative to `packages/payload-fields` unless they start with a root folder.
- No edit of `pnpm-lock.yaml`, the catalog, `turbo.json`, the workflows or `scripts/tests` unless a task cannot work without it; name such an edit in the report. Do not commit `apps/docs/src/generated` or `apps/docs/public`.
- Peers stay: `payload`, `@payloadcms/ui` `>=3.95.0 <4.0.0`; `react` `~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1` (so no `useEffectEvent`); `zod` `>=4.6.0 <5.0.0`. ESM only. Relative imports in `src` carry `.js`.
- No new column and no new index for an existing config. A boot in a test sets `typescript: { autoGenerate: false }`.
- Host CSS and tests select these, so they stay: `.money-field > input`, `.money-field > input + span`, `.money-field > p[role="alert"]`, `.jalali-date-field > p[role="alert"]`, `.jalali-date-field__input:read-only`, `.slug-field-component > div`, ids `field-<path>`, `field-<path>-unreadable`, `field-<path>-invalid`.
- Admin components work in RTL and LTR: logical CSS properties, no fixed `dir` except where a task says so.
- Every fix has a test that failed first. Never skip, weaken or delete a test. A test that pins an old behaviour is rewritten to the new promise; each task names them.
- Before a log call or catch block, load `skills/logger/SKILL.md`.
- `H=/tmp/claude-0/s/201295697200/scratchpad/bin/heavy` goes before each turbo, tsc, eslint, suite or docs command, never nested, with a long timeout. `T="$H pnpm exec turbo run"`, `F="--filter=@nexload-sdk/payload-fields --concurrency=2"`. Test scripts do not build; turbo does.
- Postgres: `PAYLOAD_FIELDS_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/nx_fields`.
- The consumer in `/home/user/gecut/nexload-e-commerce` is read-only. Public repository: state behaviour, no names of real shops, people or hosts. Plain, short English.
- No push, no publish, no version or CHANGELOG edit. Stop only processes you started.
- Conventional Commits with only the paths of the task. Each message ends with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`

## Review Focus

1. Somebody types or pastes `125,5` over a formatted amount: never saved as 1255, 125 or 15; the field shows an error on blur (Task 5).
2. Fast typing, and the form hands an older value back one render late: the text and the cursor stay (Task 5, browser in Task 9).
3. A draft of a published document takes a new slug, another document publishes that slug first, then the draft is published: it gets a suffix (Task 3).
4. The operator of a list filter changes after the date was typed: the query uses the right edge of that same day (Task 8).
5. The server runs in UTC or New York, the field in Tehran: text without an offset is stored in the time zone of the field (Task 2).

## Findings and tasks

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| fields-02 money in an unnamed group | 1 | fields-19 offsetless ISO | 2 |
| fields-03 unreadable money cut (FLD-5) | 1 | fields-20 Jalali with dashes | 2 |
| fields-06 negative amount (FLD-17) | 1, 5 | fields-21 `max` and Jalali bounds | 2 |
| fields-07 `digits: "latin"` | 1 | fields-23 odd rials in toman | 5 |
| fields-08 formatter per call | 1 | fields-25 cursor (FLD-14) | 5, 6, 9 |
| fields-13 slug query per update | 3 | fields-26 empty first render | 5 |
| fields-14 50 queries, taken slug | 3 | fields-27 cells in a drawer (FLD-19) | 7 |
| fields-15 slug of a trashed document | 3 | fields-28 className, width, style, placeholder (FLD-1, 6) | 5, 6, 7 |
| fields-16 concurrent creates | 3, 10 | fields-29 theming, locks (FLD-2, 3, 7, 8, 15, 16) | 5, 6, 7 |
| fields-17 empty slug (FLD-18) | 3 | fields-30 calendar bounds | 6 |
| fields-18 silent generator failure (FLD-4) | 7 | fields-31 list filter, existing dates | 8 |
| | | fields-38 function labels | 1 |

| Test gap or item of another unit | Task |
| --- | --- |
| Money in unnamed group, named and unnamed tab, global; refusal through real writes | 1, 9 |
| `parseMoneyToMinorUnits`: grouping, U+200E U+2212, Persian comma (persian unit) | 1 |
| Jalali text as `min`/`max` (persian unit); stored values in UTC and another process zone | 2 |
| Slug with trash, query count, 50 collisions, two titles without letters | 3, 9 |
| Zod as a namespace; `ltrText` counts UTF-16 units (schema unit) | 4 |
| Search key on Postgres with a long source | 4, 9 |
| 8 react-hooks errors under the react preset (foundation unit) | 5, 6 |
| Generator: rejected fetch, 500, unmount | 7 |
| `locale: "all"` on a localized number of a global (foundation unit) | 9 |
| Rebuild of stored search keys; `null` while somebody types (persian unit) | 10 |

**Deferred** (additive, no defect needs it, or a limit of Payload):

- *Rest of fields-38.* Three documented limits, as the verified correction says: own hooks refuse one field at a time; a stored `NaN` stays until somebody enters an amount; a version with such a value is not restored. Listing all errors together means moving every refusal from hooks to `validate`, which runs after Payload has already cut the text.
- *Validated text that is locked stays a disabled input.* FLD-3 names only the amount.
- *Custom list filter for a date in a row, tab or group.* Payload renders `admin.components.Filter` only for top-level fields. `jalaliDateRangeField` is a row. Documented.
- *Part of `payload` in server bundles (FLD-13, about 26 KB).* Not a confirmed finding of this unit, and the fix would break the API.

## Facts checked during planning

- Payload runs `parseFloat` on strings of number fields before field hooks. On Postgres today, `create` with `"1,250.50"`, `"125,000 تومان"` and `"125هزار"` stores 1, 125 and 125, drafts too. Only `beforeOperation` sees the text.
- A B-tree row holds 2,704 bytes. Random Persian search text fails the save at 1,500 characters (`index row size 2744 exceeds btree version 4 maximum 2704`); 1,300 characters pass, and compression lets some longer texts pass.
- The react preset gives 8 errors: `jalali-date-field.tsx` `preserve-manual-memoization` (2) and `refs` (5), `money-field.tsx` `set-state-in-effect` (1); plus an `exhaustive-deps` warning in `slug-field.tsx`.
- In Chromium with the real Payload `Form`, typing `1403` over the year of `۱۴۰۴/۱۰/۱۱` gives `1/۱۰/۱۱403` today.
- The browser bundle works with esbuild and the real `Form` when `AppRouterContext` is provided (`next/dist/shared/lib/app-router-context.shared-runtime`, resolved from the real path of `@payloadcms/ui`). `WhereBuilder` comes from `@payloadcms/ui/elements/WhereBuilder` with `ConfigProvider` and `ListQueryProvider` from their own subpaths, `SearchParamsContext`, and a stub for `providers/Auth/index.js`.
- `WhereBuilder` renders `admin.components.Filter` with no value, handler or index. The position of the rendered condition in the DOM (`.where-builder__or-filters > li`, `.where-builder__and-filters > li`) matches `query.where.or[i].and[j]`, also after a condition is added or removed. `useListQuery()` gives `query` and `handleWhereChange`. After a change of the operator the old value stays in the query.
- Operators of a date: `equals`, `not_equals`, `in`, `not_in`, `exists`, `greater_than`, `less_than`, `less_than_equal`, `greater_than_equal`. The SQL adapters split a comma list for `in` and `not_in`.
- `mergeFieldStyles` is not exported by `@payloadcms/ui`. `RenderDefaultCell` is.
- Zod counts code points in `min` and `max`; Payload counts UTF-16 units.

## API for other units

- `payload-preset` passes `PayloadFieldsPluginOptions` through, so `jalaliDates` works there without an edit.
- New: `withJalaliDates`, `JalaliDatesOptions`, `searchKeyField({ index })`, entry `@nexload-sdk/payload-fields/admin/jalali-date-filter`.

## File structure

| File in `src` | Responsibility |
| --- | --- |
| `plugin.ts` | plugin, endpoint; the walker moves to `internal/normalize-money.ts` (new) |
| `money/format-money.ts` | parse, format, formatter cache |
| `date/date-text.ts` (new) | text to stored instant, bounds |
| `date/jalali-dates.ts` (new) | `withJalaliDates` |
| `slug/unique-slug.ts` (new) | when to look, one query, free candidate |
| `internal/text-length.ts` (new) | UTF-16 length check for Zod |
| `admin/_use-entry-draft.ts` (new) | text of the person while it belongs to the form value |
| `admin/_use-mistake.ts` (new) | when an unfinished date is named as a mistake: after the focus left the field and the press ended |
| `admin/_money-entry.ts` (new) | form value to text and back |
| `admin/_field-box.ts` (new) | class and style of the outer element |
| `admin/_jalali-calendar.tsx` (new) | calendar popover of the field and the filter |
| `admin/_linkable-cell.tsx` (new) | cell that follows Payload's link and drawer rules |
| `admin/jalali-date-filter.tsx` (new) | list filter |
| `styles.d.ts` (new) | `declare module "*.css"` |

---

### Task 1: Money text is read exactly or refused

Findings fields-02, 03, 07, 08, the parse half of 06, the label part of 38.

**Files:**
- Create: `src/internal/normalize-money.ts`
- Modify: `src/plugin.ts`, `src/money/format-money.ts`, `src/money/index.ts`, `src/internal/field-label.ts` and its callers `src/internal/entry-label.ts`, `src/admin/jalali-date-field.tsx`, `src/admin/slug-field.tsx`
- Test: `test/money.test.mjs`, `test/plugin-order.test.mjs`, new `test/money-refusal.test.mjs`, `test/integration/sqlite.test.mjs`

**Interfaces:**
- Consumes: `normalizeNumberText(text: string): string | null`, `parseNumber`, `formatNumber` from `@nexload-sdk/persian/digits`.
- Produces:
  - `normalizeMoneyFields(fields: Field[], data: unknown, blocks: BlockMap): unknown` in `normalize-money.ts` (the present walker, still copy-on-write).
  - `parseMoneyToMinorUnits(input, currency): number`, same signature and errors (`TypeError("Invalid money input.")`, both `RangeError`s), now strict.
  - `fieldLabel(label: unknown, i18n: { language?: string, t?: unknown } | undefined): string | undefined`. A function label is called with `{ i18n, t: i18n.t }`.

- [ ] **Step 1: Write the failing tests**

```js
// parseMoneyToMinorUnits
for (const text of ["125,5", "1,2,3", "12,34", "125_000", "1234,567", "125هزار", "125,000 تومان"]) assert.throws(() => parseMoneyToMinorUnits(text, "IRT"), TypeError);
assert.equal(parseMoneyToMinorUnits("\u200e\u2212۱۲۵٬۰۰۰", "IRT"), -125000);
assert.equal(parseMoneyToMinorUnits("۱۲۵،۰۰۰", "IRT"), 125000);
for (const n of [-5, -125000, 0, 9007199254740991]) assert.equal(parseMoneyToMinorUnits(formatMoney(n, "IRT", { locale: "fa-IR", showCurrency: false }), "IRT"), n);

// moneyField display
assert.equal(shown(moneyField({ name: "price", currency: "IRT", display: { digits: "latin" } }), 125000), "125,000 تومان");
assert.equal(shown(moneyField({ name: "price", currency: "IRT" }), 125000), "۱۲۵٬۰۰۰ تومان");           // unchanged
assert.equal(shown(moneyField({ name: "price", currency: "IRT", display: { digits: "latin", locale: "fa-IR" } }), 125000), "۱۲۵٬۰۰۰ تومان"); // an explicit locale wins

// cache: count constructions through a wrapped Intl.NumberFormat
1000 calls of formatMoney with one display -> at most 1 construction; 200 different locale/grouping/fraction keys -> correct text, and the first key is built again (bound 50)

// walker: same result for a collection and a global
{ type: "group", fields: [price] }, a group with name "", named tab, unnamed tab, row inside an unnamed group: "125,000" -> 125000; the input object is not changed

// labels: label: ({ t }) => t("general:price"), also on the enclosing block and array
the ValidationError of a refused entry holds the translated label
```

  Real writes in `test/integration/sqlite.test.mjs`, one collection with `versions.drafts` and one global, price at the top level and in an unnamed group. For each of `create`, `create({ draft: true })`, `update` by id, `update` by `where`, `updateGlobal`:

```js
for (const text of ["125هزار", "125,000 تومان", "125_000", "125,5", "1234,567", "1,2,3"]) refused, error path is "price", and the stored amount is the old one
"1,250.50" -> refused with money.integer when validation runs
"125،000", "۱۲۵٬۰۰۰", "125,000" -> 125000;  "" and "  " -> null
```

  `update` by `where` reports the refusal in `errors` and leaves the document.
- [ ] **Step 2: Run** `$T test test:sqlite $F`. Expected: FAIL: `125,5` gives 1255, the unnamed group stores 125, `"1,250.50"` stores 1.
- [ ] **Step 3: Implement.**
  - `normalizeMoneyValue(text)`: `""` after trim gives `null`; otherwise `parseNumber(trimmed) ?? UNREADABLE_ENTRY`. Never the raw text, and not `NaN`, which a JSON copy turns into `null`. A fraction or an unsafe integer stays a number, so validation refuses it; a draft without draft validation can hold it, as today (document it).
  - A `group` without a truthy `name` is walked like a row.
  - `parseMoneyToMinorUnits` uses `normalizeNumberText`; `null` throws the `TypeError`. `normalizedNumber` goes away.
  - `moneyField`: leave the default `locale: "fa-IR"` out only when `options.display?.digits === "latin"` and no `locale` key is given.
  - Formatter cache: a `Map` of at most 50 entries, key from locale, grouping and fraction digits; a hit moves the entry to the end, the oldest entry leaves.
- [ ] **Step 4: Run** `$T test test:sqlite lint $F`. Expected: PASS. Rewrite only tests that pin loose grouping or a function label shown as the field name.
- [ ] **Step 5: Commit** `fix(payload-fields)!: refuse money text that cannot be read exactly`

---

### Task 2: Dates are stored in the time zone of the field

Findings fields-19, 20, 21.

**Files:**
- Create: `src/date/date-text.ts`
- Modify: `src/date/index.ts`
- Test: `test/jalali.test.mjs` (also runs as `test:tz` with `TZ=America/New_York`)

**Interfaces:**
- Produces, in `date-text.ts`:
  - `toStorableDate(value: unknown, appearance: JalaliPickerAppearance, timeZone: string): unknown` (`null` when it is no date).
  - `resolveBound(text: string, edge: "start" | "end", appearance: JalaliPickerAppearance, timeZone: string): Date | null`.
  - `dayEdge(picked: { year: number, month: number, day: number }, edge: "start" | "end", appearance: JalaliPickerAppearance, timeZone: string): Date`: first or last millisecond of that Jalali day, or of the Jalali month for `monthOnly`. Task 8 uses it.
- `clientProps` of the field gain `min` and `max` as ISO strings, only when set. Task 6 reads them.

- [ ] **Step 1: Write the failing tests.** Time zone `Asia/Tehran` (+03:30). Each row goes through the `beforeValidate` hook of the field:

| Appearance | Input | Stored |
| --- | --- | --- |
| dayOnly | `2025-09-24T23:30` | `2025-09-24T08:30:00.000Z` |
| dayOnly | `2025-09-24` | `2025-09-24T08:30:00.000Z` |
| dayOnly | `1404-07-02`, `۱۴۰۴-۰۷-۰۲`, `1404/7/2` | `2025-09-24T08:30:00.000Z` |
| monthOnly | `2025-10-10`, `1404-07-18` | `2025-09-23T08:30:00.000Z` (1 Mehr) |
| dayAndTime | `2025-09-24T10:00` | `2025-09-24T06:30:00.000Z` |
| dayAndTime | `2025-09-24` | `2025-09-23T20:30:00.000Z` |
| dayAndTime | `1404/07/02 10:00` | `2025-09-24T06:30:00.000Z` |
| any | `2025-09-24T10:00:00.000Z`, `2025-09-24T10:00:00+02:00`, a `Date` | unchanged |
| any | `1404-13-01`, `1404-07-02x`, `garbage` | refused with `date.invalid` |

```js
// bounds, dayOnly, max "2025-09-24" and again max "1404/07/02" and "1404-07-02"
validate("2025-09-24T08:30:00.000Z") === true;  validate("2025-09-24T20:29:59.999Z") === true;  validate("2025-09-24T20:30:00.000Z") is date.max
// min "1404/07/02": 2025-09-23T20:30:00.000Z passes, one ms earlier is date.min
// monthOnly, max "1404/07": refused as a bound; max "1404/07/01" allows every day of Mehr
// dayAndTime, max "1404/07/02 10:00" and max "2025-09-24T06:30:00.000Z": exact
assert.throws(() => jalaliDateField({ name: "d", min: "soon" }), /Invalid Jalali date bounds\./); // also min > max
// range field: start "2025-09-24T23:30", end "2025-09-25T01:00" without offset compare in the zone of the field
```

  `dayAndTime` with a date-only `max`: the last millisecond of that day.
- [ ] **Step 2: Run** `$T test test:tz $F`. Expected: FAIL; the results differ between the two process zones.
- [ ] **Step 3: Implement.** Digits to Latin first. Text with four-digit year 1200 to 1599, dashes and no time is Jalali; with a time it stays Gregorian (an ISO date-time). Gregorian date-only text goes through the picked-day path, so `dayOnly` and `monthOnly` give noon. Text with `Z` or an offset is returned as it is. The order check of `jalaliDateRangeField` reads both sides through `toStorableDate`.
- [ ] **Step 4: Run** `$T test test:tz test:sqlite lint $F`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payload-fields)!: resolve date text and bounds in the time zone of the field`

---

### Task 3: Slugs: fewer queries, no taken slug, no empty slug

Findings fields-13, 14, 15, 16, 17.

**Files:**
- Create: `src/slug/unique-slug.ts`
- Modify: `src/slug/index.ts`, `src/slug/format-slug.ts`
- Test: `test/slug.test.mjs`, `test/integration/sqlite.test.mjs`

**Interfaces:**
- Produces: `findFreeSlug(args: { base: string, name: string, collection: string, id?: string | number, req: PayloadRequest }): Promise<string>`; `needsSlugLookup(args: { base: string, storedSlug: unknown, operation?: string, storedStatus: unknown, nextStatus: unknown }): boolean`.
- `formatSlugHook` returns `string | null | undefined`, never `""`.

- [ ] **Step 1: Write the failing tests**

```js
// needsSlugLookup: false only for operation "update", base === storedSlug, and (storedStatus !== "draft" || nextStatus === "draft")
// findFreeSlug asks once:
{ where: { and: [{ slug: { in: ["a", "a-2", …, "a-50"] } }, { id: { not_equals: 7 } }] }, select: { slug: true }, limit: 50, pagination: false, depth: 0, trash: true, fallbackLocale: false, overrideAccess: true, showHiddenFields: true, locale, req }
taken a, a-2, a-4 -> "a-3";  all 50 taken -> matches /^a-[0-9a-f]{8}$/, one query

// formatSlugHook
title "!!!" on create -> null;  title changed to "!!!" on update -> the stored slug;  unlocked slug "" or "---" -> null
```

  SQLite, collection with `trash: true` and `versions.drafts`, a counter on `payload.db.find`:
  - an update of another field, and one that sends the same title again, runs no slug query;
  - the slug of a trashed document is taken: the second document gets `-2`; restoring the first one works;
  - 50 stored collisions: the 51st create succeeds;
  - two documents titled `"!!!"` and `"؟؟"` are both saved with `slug: null`;
  - document A is published with slug `x`; a draft save changes it to `a`, which only the versions table holds; document B is created and published with `a`; publishing A gives `a-2`;
  - two creates at once with the same title: at least one succeeds; a refused one is a `ValidationError` at `slug`, and a retry succeeds.
- [ ] **Step 2: Run** `$T test test:sqlite $F`. Expected: FAIL.
- [ ] **Step 3: Implement.** The random suffix is the first 8 characters of `crypto.randomUUID()` (the global, no Node import). `id` as today. A required slug that becomes `null` is refused by Payload's `required`; that is wanted. Keep the present rule that a nested slug (path longer than the name) is not looked up. Rewrite "suffixes collisions and preserves request context": the mock reads the `in` list; the promise stays. Fixing concurrent creates needs a retry around the whole operation, which a field cannot do, so Task 10 documents it.
- [ ] **Step 4: Run** `$T test test:sqlite lint $F`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payload-fields)!: look slugs up once, count trashed ones and never store an empty slug`

---

### Task 4: Schema entry and search key

Items of the schema unit; test gap of the search key.

**Files:**
- Create: `src/internal/text-length.ts`
- Modify: `src/schema/index.ts`, every other `src` file that imports `zod`, `src/search/index.ts`
- Test: `test/schema.test.mjs`, `test/search-key.test.mjs`, `test/integration/search-key.postgres.test.mjs`

**Interfaces:**
- Produces: `textLength(bounds: { minimum?: number, maximum?: number }): z.core.$ZodCheck<string>`, the pattern of `packages/payload-schema/src/internal/length-check.ts` (issues `too_small`/`too_big`, `origin: "string"`, `inclusive: true`; `bag.minimum`/`bag.maximum` in `onattach`). Do not import that internal file.
- `SearchKeyFieldOptions.index?: boolean`, default `true`.

- [ ] **Step 1: Write the failing tests**

```js
const { schema } = schemaFields.ltrText({ minLength: 2, maxLength: 3 });
assert.equal(schema.safeParse("😀").success, true);        // 2 units
assert.equal(schema.safeParse("😀😀").success, false);     // 4 units, too_big
assert.deepEqual([z.toJSONSchema(schema).minLength, z.toJSONSchema(schema).maxLength], [2, 3]);

// browser bundle of dist/schema/index.js (esbuild, minify, metafile, payload marked external)
assert.ok(localeBytes <= 4_096);                           // sum of bytesInOutput of inputs with "/locales/"

assert.equal(searchKeyField({ name: "k", sources: ["title"], index: false }).index, false);
assert.equal(searchKeyField({ name: "k", sources: ["title"] }).index, true);
```

  Postgres: a source of 4,000 characters built from a fixed pseudo-random sequence (seeded, so each run is the same) saves with `index: false` and is found by `like`; with the default the save is refused with `/index row size/`. The second assertion pins the documented limit.
- [ ] **Step 2: Run** `$T test $F` and `PAYLOAD_FIELDS_POSTGRES_URL=… $T test:postgres $F`. Expected: FAIL.
- [ ] **Step 3: Implement.** `import * as z from "zod"`, types with `import type * as z`. Nothing stores or exports the namespace object. The default index stays, so no existing database changes.
- [ ] **Step 4: Run** the same commands and `$T lint $F`. Expected: PASS. Note the measured bundle size for the changeset.
- [ ] **Step 5: Commit** `feat(payload-fields)!: count text length as Payload does and make the search key index optional`

---

### Task 5: Money input without effects, react lint preset

Findings fields-06, 23, 26, the money half of 25, 28, 29.

**Files:**
- Create: `src/admin/_use-entry-draft.ts`, `src/admin/_money-entry.ts`, `src/admin/_field-box.ts`
- Modify: `src/admin/money-field.tsx`, `src/admin/_shown-amount.ts`, `src/money/index.ts` (only if props change), `eslint.config.mjs`, `test/admin-harness.mjs`
- Test: `test/money.test.mjs`, new `test/entry-draft.test.mjs`, new `test/money-entry.test.mjs`

**Interfaces:**
- Produces:
  - `useEntryDraft<V>(value: V): { text: string | null, change: (text: string, sent: V) => void, settle: (text: string) => void }`. `text` is `null` when the form value is not the one of the person. Tasks 6 and 8 use it.
  - `moneyEntryText(value: number, options: MoneyEntryOptions): string | null`; `readMoneyEntry(text: string, options: MoneyEntryOptions): number | null` (`null` when not readable); `type MoneyEntryOptions = { currency: MoneyCurrencyDefinition, display: MoneyDisplayOptions, displayCurrency?: "IRR" | "IRT" }`.
  - `typesIntoOwnSeparators(previous: string, next: string): boolean`: true for one inserted character that is no separator with nothing removed, or for a pure removal.
  - `fieldBox(base: string, admin: { className?: string, style?: CSSProperties, width?: CSSProperties["width"] } | undefined, error: boolean): { className: string, style: CSSProperties }`: classes `field-type <base> [className] [error]`; style is `admin.style`, plus `--field-width` when `width` is set, else `flex: "1 1 auto"`, unless `admin.style.flex` is set. Tasks 6 and 7 use it.

The draft: state `{ text, seen: V, waiting: V[] } | null`, compared with `Object.is`. `change` appends `sent` to `waiting` unless it equals the last entry (or `seen` when `waiting` is empty). In render: value equal to `seen` keeps the draft; value found in `waiting` makes it `seen` and drops the entries up to it; any other value drops the draft. The update is a set-state during render, not an effect, and no ref is read in render. `settle` replaces only the text.

- [ ] **Step 1: Write the failing tests.** The harness gets `lateValue: true` in `mountAdmin` (a sent value arrives one render later) and renders again while a set-state happened during render.

```js
// entry-draft
change("1", 1), change("12", 12); values arrive 1, 12 -> text stays "12" all the time
A -> B -> A before any arrival, then B, then A -> text stays; then value C (autosave answer or reset) -> text null

// money-entry; IRR shown as IRT
moneyEntryText(12345) is "۱٬۲۳۴٫۵" -> readMoneyEntry gives 12345;  12340 -> "۱٬۲۳۴", no ".0"
moneyEntryText(125000, { display: { locale: "de-DE" } }) reads back to 125000 // falls back to the form without `locale`
every n in [-12345, -5, 0, 7, 12345, 9007199254740991]: readMoneyEntry(moneyEntryText(n)) === n

// component
first render of 125000, before any effect: input value "۱۲۵٬۰۰۰"
-5000 with allowNegative: shows a minus, append "1" -> sends -50001, blur shows the grouped amount
12345 rial shown in toman: focus, type "6", delete it, blur -> the last sent value is 12345
"1,000" + "5" -> 10005;   paste "125,5" over "1,000" -> UNREADABLE_ENTRY, no alert before blur, alert after blur
paste "1,5" over "1,000" -> UNREADABLE_ENTRY (never 15)
each prefix of "125,000" typed: no alert;  "125هزار": alert at once, sent UNREADABLE_ENTRY
config or permission lock -> <span class="money-field__text" id="field-price">۱۲۵٬۰۰۰</span>, no input, currency kept
`disabled` of the form -> read-only input, same text
admin.className, width "50%", style, placeholder { fa, en } reach the outer element and the input
.money-field__currency on the currency; p[role=alert] is a direct child of .money-field, with class money-field__error and id field-price-unreadable, before the input
```

  `renderToString` with real React of a formatted amount holds the text (first render on the server).
- [ ] **Step 2: Run** `$T test $F`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The text comes from `draft.text ?? moneyEntryText(value)`; delete the effect and the ref.
  - `moneyEntryText` uses the display form only when it reads back to the same amount, otherwise the form without `locale`. The cell keeps `toShownAmount` and its rounding.
  - While `typesIntoOwnSeparators` holds and the draft was not strict before, group separators are removed before the read. Any other edit makes the draft strict until blur or an empty input.
  - Unreadable text made only of digits, separators and a sign is unfinished: send `UNREADABLE_ENTRY`, show the alert on blur. Other text alerts at once.
  - The input keeps the direction of the page. `className`, `style` and `placeholder` come from `field.admin`; `getTranslation`-style records use the language of `i18n`.
  - `eslint.config.mjs` uses `@nexload-sdk/eslint-config/react.js`; `money-field.tsx` and the new files are clean. The seven errors of `jalali-date-field.tsx` stay for Task 6, so Task 5 lints with `eslint src --ignore-pattern "src/admin/jalali-date-field.tsx"` and says so in the report.
  - Rewrite "a money field that the config makes read-only is locked": the lock is text now.
- [ ] **Step 4: Run** `$T test $F` and `$H pnpm -C packages/payload-fields exec eslint src --ignore-pattern "src/admin/jalali-date-field.tsx"`. Expected: PASS, no error.
- [ ] **Step 5: Commit** `fix(payload-fields)!: keep every amount readable and editable in the Admin`

---

### Task 6: Date input and calendar

Findings fields-25, 30, the date half of 28 and 29.

**Files:**
- Create: `src/admin/_jalali-calendar.tsx`, `src/styles.d.ts`
- Modify: `src/admin/jalali-date-field.tsx`, `esbuild.config.mjs`, `package.json` (`sideEffects`), `test/admin-harness.mjs` (strip each `*.css` import)
- Test: `test/jalali-admin.test.mjs`, `test/contracts.test.mjs`

**Interfaces:**
- Consumes: `useEntryDraft`, `fieldBox` (Task 5); `min`, `max` in `clientProps`, `toStorableDate` (Task 2).
- Produces:
  - `JalaliCalendar` with props `{ appearance, timeZone, value: Date | null, min?: Date, max?: Date, yearsAhead: number, digits: "persian" | "latin", onPick: (picked: { year: number, month: number, day: number }) => void }`. Task 8 uses it.
  - `calendarRange(input: { today: Date, value: Date | null, min?: Date, max?: Date, yearsAhead: number, timeZone: string }): { startMonth: Date, endMonth: Date, shown: Date }`, exported from the same file for the tests.
  - `dist/admin/jalali-calendar.css`.

- [ ] **Step 1: Write the failing tests**

```js
// cursor: with lateValue, typing "1403" character by character over the year of "۱۴۰۴/۱۰/۱۱"
the input shows exactly the typed text after each key; blur formats it to "۱۴۰۳/۱۰/۱۱"
an autosave answer with the same instant does not touch the text; another date replaces it

// calendarRange, today in 1405, yearsAhead 0
max in Mehr 1404 -> endMonth Mehr 1404, shown is clamped into the range
min in 1407 -> endMonth Esfand 1407, shown is the month of min
a stored date outside min..max or the offered years -> the range is widened to its month
// DayPicker gets disabled: [{ before: min }, { after: max }], compared by day of the zone, and by month for monthOnly
without min and max nothing is disabled

// layout and locks
the input has no dir attribute; className, width, style reach the outer element
admin.placeholder wins, text or record; default "۱۴۰۵/۰۱/۳۱", with time "۱۴۰۵/۰۱/۳۱ ۱۴:۳۰", timeOnly "۱۴:۳۰", Latin digits for digits "latin" or an English panel
form `disabled`: the clear button is rendered and disabled; config or permission lock: no button, as today
p[role=alert] is a direct child of .jalali-date-field with class jalali-date-field__error and id field-<path>-invalid, before the input

// build output
dist/admin/jalali-calendar.css starts with "@layer payload-default {" and holds ".rdp-root"
only dist/admin/jalali-date-field.js imports a css file, and as "./jalali-calendar.css"
```

- [ ] **Step 2: Run** `$T test $F`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Split the calendar out; `jalali-date-field.tsx` keeps the text, the locks and the popover state. The draft hook replaces its refs. The default placeholder is a constant and reads no clock, so server and client agree.
  - `esbuild.config.mjs` writes the CSS file: the text of `react-day-picker/style.css` inside `@layer payload-default { … }`, so host CSS wins without `!important`. A small esbuild plugin keeps `./jalali-calendar.css` external. `package.json`: `"sideEffects": ["*.css"]`.
  - Own layout rules use logical properties (`inset-inline-start`, `margin-inline`).
  - Rewrite the tests that expect no clear button while `disabled`, the alert after the input, and `dir="ltr"`.
- [ ] **Step 4: Run** `$T test test:tz lint $F`. Expected: PASS, and the react preset gives no error in the whole package.
- [ ] **Step 5: Run** `$H node --test --test-name-pattern="payload-fields" scripts/tests/packages.test.mjs` after a build. Expected: PASS (`sideEffects` is one of the two allowed values).
- [ ] **Step 6: Commit** `fix(payload-fields)!: keep the cursor in Jalali dates and limit the calendar to min and max`

---

### Task 7: Cells, slug and text components

Findings fields-18, 27, the rest of 28 and 29.

**Files:**
- Create: `src/admin/_linkable-cell.tsx`
- Modify: `src/admin/{money-cell,jalali-date-cell,formatted-cell,slug-field,validated-text-field}.tsx`, `src/plugin.ts` (endpoint), `test/admin-harness.mjs` (`RenderDefaultCell`)
- Test: `test/slug-admin.test.mjs`, `test/validated-text-admin.test.mjs`, new `test/cells-admin.test.mjs`, `test/slug.test.mjs`

**Interfaces:**
- Consumes: `fieldBox` (Task 5).
- Produces: `LinkableCell(props: DefaultCellComponentProps & { cellData: string })`. With `link` it renders `RenderDefaultCell` with `clientProps={props}`, `columnIndex={props.columnIndex}`, `isLinkedColumn`; otherwise `DefaultCell`. `RenderDefaultCell` reads the drawer context, so a click in a drawer selects the row.

- [ ] **Step 1: Write the failing tests**

```js
// each of the three cells
link: true  -> element type RenderDefaultCell, clientProps.cellData is the formatted text, isLinkedColumn true, columnIndex passed
link: false -> DefaultCell with the formatted text;  extra props of a wrapping host cell arrive unchanged

// slug generator, stubbed fetch
rejects            -> FieldError shows slug.failed, the button is usable again, no unhandledRejection
500 with { error: { message: "پیام" } } -> FieldError shows "پیام"
500 with HTML      -> slug.failed, no parser text
200 { slug: "" }   -> slug.failed, the old slug stays
fetch got credentials "include" and an AbortSignal; unmount aborts it, and nothing is set afterwards
the message goes away at the next edit of the slug and at the next try

// endpoint: a generator that returns "" or "---" -> 500 PAYLOAD_FIELDS_GENERATION_FAILED, one log record

// slug-field-component__control is on the direct child div; className, width, style, placeholder reach slug and validated text
```

- [ ] **Step 2: Run** `$T test $F`. Expected: FAIL.
- [ ] **Step 3: Implement.** Load the logger skill first: the browser does not log this failure, because the person sees it and the endpoint logs it once. An empty generated slug takes the same path as a throwing generator. Fix the `exhaustive-deps` warning in `slug-field.tsx`. The message lives in state and is shown through `FieldError` with `path=""`, as the money field does.
- [ ] **Step 4: Run** `$T test lint $F`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(payload-fields): show a failed slug generator and select rows from cells in a drawer`

---

### Task 8: Jalali list filter and existing date fields

Finding fields-31.

**Files:**
- Create: `src/admin/jalali-date-filter.tsx`, `src/date/jalali-dates.ts`
- Modify: `src/date/index.ts`, `src/plugin.ts`, `package.json` (export), `esbuild.config.mjs`, `src/i18n/messages.ts`, `test/contracts.test.mjs` (admin entries 7 to 8)
- Test: new `test/jalali-filter.test.mjs`, new `test/jalali-dates.test.mjs`, `test/integration/sqlite.test.mjs`

**Interfaces:**
- Consumes: `dayEdge`, `toStorableDate` (Task 2), `useEntryDraft` (Task 5), `JalaliCalendar` (Task 6).
- Produces:

```ts
// @nexload-sdk/payload-fields/admin/jalali-date-filter
export function JalaliDateFilter(props: { name: string, appearance: JalaliPickerAppearance, display: JalaliDateDisplayOptions, timeZone: string }): ReactNode;
export function toFilterValue(text: string, operator: string, options: { appearance: JalaliPickerAppearance, timeZone: string }): string | null; // null: not readable

// root and ./date
export type JalaliDatesOptions = {
  timeZone?: string;
  display?: JalaliDateDisplayOptions;
  field?: (field: DateField) => false | undefined | { display?: JalaliDateDisplayOptions; pickerAppearance?: JalaliPickerAppearance };
};
export function withJalaliDates(fields: Field[], options?: JalaliDatesOptions): Field[];

// plugin
export type PayloadFieldsPluginOptions = { /* as today */ jalaliDates?: boolean | JalaliDatesOptions };
```

- [ ] **Step 1: Write the failing tests**

`toFilterValue("1404/07/02", operator)`, Tehran:

| Operator | dayOnly | dayAndTime |
| --- | --- | --- |
| `equals`, `not_equals` | `2025-09-24`, which Payload compares as a whole day (the noon instant where that noon lies in another day of UTC, for example +13:00) | `null` without a time; `1404/07/02 10:00` gives `2025-09-24T06:30:00.000Z` |
| `greater_than_equal`, `less_than` | `2025-09-23T20:30:00.000Z` | same; with a time that instant |
| `greater_than`, `less_than_equal` | `2025-09-24T20:29:59.999Z` | same; with a time that instant |
| `in`, `not_in` | `1404/07/02، 1404/07/03` gives the noon instant of each day and the three that Payload's date input stores (12:00, 11:30 and 11:15 UTC), joined with `,` | each part needs a time |

```js
// component, stubbed useListQuery and a DOM position
unreadable text -> handleWhereChange is not called, aria-invalid is true;  empty text -> the value is removed from the condition
position or 1, and 2 -> only or[1].and[2] changes, the other conditions keep their identity
a value from the URL is shown as Jalali text; the query changes from greater_than_equal to less_than_equal -> the value becomes the end of the same day
`exists` -> a select with the values "true" and "false" and translated labels
the field of the condition changes -> the old text is gone

// withJalaliDates
sets Field, Cell and Filter only where missing; keeps a host component; walks group, row, collapsible, tabs, array, blocks
skips a field with custom.nexload.jalaliDate, one with `timezone`, and one for which `field` returns false
appearance: admin.date.pickerAppearance, "default" or none -> dayOnly
a write of "garbage" is refused with date.invalid; the input config is not changed

// plugin with jalaliDates: true, after buildConfig, with and without `trash`
the field names, their order, index and admin flags of every collection and global equal the config without the option
updatedAt, createdAt and deletedAt have a Jalali Cell and Filter, with time;  `timestamps: false` adds nothing
jalaliDateField sets components.Filter, except for timeOnly; an own Filter in overrides wins
```

  SQLite: `payload.find` with the filter values of one day finds the documents of 1404/07/02 stored at 00:00, noon and 23:59 Tehran time, and none of the neighbours.
- [ ] **Step 2: Run** `$T test test:sqlite $F`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The filter finds its place with a callback ref: the index of its `li` in `.where-builder__and-filters`, and of that list's `li` in `.where-builder__or-filters`. It reads the operator and the value from `query.where.or[i].and[j][name]` and writes a new `where` through `handleWhereChange`. Without a place it renders the input disabled.
  - After a change of the operator it writes the value again for the day it shows. This write runs in an effect that depends on the operator only and does nothing when the value is right already, so it cannot loop.
  - Timestamps: declare them exactly as Payload does (`updatedAt`, then `createdAt`, then `deletedAt` with `trash`; `admin: { disableBulkEdit: true, hidden: true }`, `index: true`, label `({ t }) => t("general:<name>")`) only where the collection has `timestamps !== false` and does not declare them. Then no migration appears. Appearance `dayAndTime`.
  - The plugin applies the helper to all collections, globals and shared `config.blocks`, also those of earlier plugins (order 900).
  - The filter entry imports `./jalali-calendar.css` too.
- [ ] **Step 4: Run** `$T test test:sqlite lint $F`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payload-fields): add a Jalali list filter and Jalali dates for existing fields`

---

### Task 9: Same cases on both databases, browser proof

**Files:**
- Create: `test/fixtures/{config,cases}.mjs`, `test/integration/postgres.test.mjs`, `test/browser/{admin.browser.mjs,bundle.mjs,app.jsx,filter-app.jsx}`
- Modify: `test/integration/sqlite.test.mjs`, `package.json` scripts (`test:postgres` runs both Postgres files; new `check:browser`)

**Interfaces:**
- Consumes: everything above.
- Produces: `fieldsCases(t: TestContext, payload: Payload): Promise<void>` and `fieldsConfig({ db }): Promise<SanitizedConfig>`, modelled on `packages/payload-schema/tests/fixtures`.

- [ ] **Step 1: Move the cases** of Tasks 1, 2, 3 and 8 from `sqlite.test.mjs` into `cases.mjs`, and add:
  - a localized money field of a global written with `locale: "all"`: readable text in each locale is stored, unreadable text in one locale refuses the write (the limit of number text in `locale: "all"` is stated for collections and globals alike);
  - the search key round trip of the present suites.
  Every case of the old file is still in one of the two files; list them in the report.
- [ ] **Step 2: Postgres.** Schema name `payload_fields_${Date.now()}`, dropped at the end with `lock_timeout = '10s'`; skipped without the URL. Payload pushes an unchanged schema once per process, so each file boots its own config; two boots in one file need `await setImmediate()` from `node:timers/promises` between them, as in `packages/seo/test/integration/fixture.mjs`.
- [ ] **Step 3: Run** `$T test:sqlite $F` and `PAYLOAD_FIELDS_POSTGRES_URL=… $T test:postgres $F`. Expected: PASS with the same case names. Fix a difference in `src`, not in the case.
- [ ] **Step 4: Write the browser check** with the setup from "Facts checked during planning": esbuild from `createRequire(import.meta.resolve("@nexload-sdk/bundler"))`, `define` for `process.env.NODE_ENV`, CSS as `empty` except the calendar CSS, no network. Playwright comes from `createRequire` of `/opt/node-tools/` or the normal lookup; without it the script fails with one clear line (it is run by hand and is not part of `test`). Each case runs with `dir="rtl" lang="fa"` and `dir="ltr" lang="en"`:
  1. date: caret in the middle, type `1403` over the year: text and `selectionStart` are right after each key; blur formats it; the form value is `2024-12-31T08:30:00.000Z` (11 Dey 1403); after a half-typed `1404/07`, a mouse press of 40 ms on a day of the open calendar chooses it, on the clear button it clears, on a button after the field it reaches that button and then the message shows;
  2. money: caret in the middle of `125,000`, type two digits, then Backspace: caret and value are right; `125,5` alerts after blur;
  3. calendar with `min` and `max`: days outside are disabled and cannot be picked, the last day can; the popover stays inside the window at a width of 390;
  4. filter in the real `WhereBuilder`: type a day, change the operator, add a second condition, remove the first: the query is right after each step;
  5. a host rule `.rdp-day { color: rgb(1, 2, 3) }` without `!important` wins.
- [ ] **Step 5: Run** `$T build $F`, then `$H pnpm -C packages/payload-fields check:browser`. Expected: PASS. Put the output in the report. A failure is fixed in `src` with a unit test where the harness can show it.
- [ ] **Step 6: Run** `$H node --test scripts/tests/tasks.test.mjs`. Expected: PASS without an edit of `turbo.json` or the workflows (`PAYLOAD_FIELDS_POSTGRES_URL` is declared; `check:browser` is no `test*` script).
- [ ] **Step 7: Commit** `test(payload-fields): run the same cases on SQLite and Postgres and prove the Admin in a browser`

---

### Task 10: Docs, skill, changesets, final checks

**Files:**
- Modify: `packages/payload-fields/README.md`; `docs/packages/PAYLOAD-SUITE.md` (section D) and the row in `docs/packages/OVERVIEW.md`; `apps/docs/src/content/docs/packages/payload-fields/{index,guides,api,optimization,agents}.mdx`; `apps/docs/examples/payload-fields.ts`; `skills/payload-fields/{core,iranian-fields,jalali-date,money,slug}` with references and evals
- Create: `.changeset/payload-fields-money.md`, `payload-fields-dates.md`, `payload-fields-slug.md`, `payload-fields-admin.md` (all `"@nexload-sdk/payload-fields": major`), `payload-fields-jalali-lists.md` (`minor`)

- [ ] **Step 1: Write the docs.** Each statement matches `src`. They must say:
  - money: accepted text and the refusal; the plugin is needed for text from the API, and without it Payload cuts the text; money in blocks of a rich text is not read by the plugin; send `blockType` with each block row: without it an amount is read only when every block that has its name uses it as an amount, and Payload can cut the text of any other; a fraction can stay in a draft; `null` or the refusal word while somebody types is not finished input, so do not alert before blur;
  - dates: the table of Task 2; bounds by day, month and instant;
  - slug: `null` instead of `""`; next to the suffix rule: two creates at the same moment can still collide, the unique index refuses one with a `ValidationError` at the slug, retry it;
  - search key: rebuild stored keys after the upgrade of `@nexload-sdk/persian`, once for each locale of a localized key, and only after every writer and every query service runs the new version; the B-tree limit of 2,704 bytes on Postgres (some 1,300 Persian characters), `index: false` and a `pg_trgm` index in place of it;
  - filter and helper: usage, import map command, only top-level fields, `equals` finds the whole UTC day of a day-only field, also where Payload's own picker wrote it; `in` finds the instants that this package and that picker store, and no other time of the day; use a range for timestamps, for a converted `monthOnly` field and for imported dates;
  - CSS: the classes of this version, the cascade layer, `className`, `width`, `style`, `placeholder`; which host workarounds can go;
  - limits from "Deferred".
- [ ] **Step 2: Write the changesets**, each break as before and after with what to do:

| Break | Before | After |
| --- | --- | --- |
| `create({ data: { price: "125,000 تومان" } })` with the plugin | 125 stored | refused at `price` |
| `"1,250.50"` for an integer amount | 1 stored | refused; a draft without validation keeps 1250.5 |
| `parseMoneyToMinorUnits("125,5", "IRT")` | 1255 | `TypeError` |
| `moneyField({ display: { digits: "latin" } })` | Persian digits | Latin digits |
| `"1404-07-02"` in a date field | a Gregorian date in the year 1404 | 2 Mehr 1404 |
| `"2025-09-24T10:00"` in a date field | time zone of the server | time zone of the field |
| `max: "2025-09-24"` with `dayOnly` | refuses that day | allows that day |
| `max` as Jalali text with `/` | throws when the module loads | a Jalali bound |
| Slug of a title without letters, cleared slug | `""` | `null`; query for both while old rows exist |
| More than 50 equal slugs | the save fails | a random suffix |
| Locked amount in the Admin | read-only input | `<span class="money-field__text">` |
| Alert of money and date | after the input | before the input, still a direct child |
| Date input | `dir="ltr"` | direction of the page |
| Calendar CSS | outside a layer | in `@layer payload-default` |
| `schemaFields.ltrText` length | code points | UTF-16 units |

- [ ] **Step 3: Run** `$H pnpm skills:check`, `$H pnpm test:repo`, `$H pnpm exec changeset status --since=main-6a5xa3`, and the docs build and tests of `apps/docs`; then restore the generated files. Expected: PASS; the status names only `payload-fields` from the new files.
- [ ] **Step 4: Final checks.** `$T build lint test test:tz test:sqlite $F`, `test:postgres` with the URL, `check:browser`, and `$T test --filter=@nexload-sdk/payload-preset --concurrency=2`. Coverage: `$H node --experimental-test-coverage --test-coverage-include="packages/payload-fields/dist/**" --test packages/payload-fields/test/*.test.mjs`; at least 90 % of lines, or name what a unit test cannot reach.
- [ ] **Step 5: Check the consumer read-only.** For each call site of money, date, slug and cells in `apps/cms/src/shared`, state in the report what changes for it. Its selectors and ids from "Global Constraints" still exist in the DOM of `check:browser`.
- [ ] **Step 6: Commit** `docs(payload-fields): describe the next major and add its migration notes`
