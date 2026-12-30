# @nexload-sdk/payload-fields

**Semantic Payload CMS field factories and Admin UI components for Unicode slugs, Jalali dates, integer money, and Iranian identity fields.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/payload-fields/) · [API reference](https://gecut.github.io/nexload-sdk/packages/payload-fields/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payload-fields)](https://www.npmjs.com/package/@nexload-sdk/payload-fields)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Payload 3 | React 19](https://img.shields.io/badge/runtime-Node%20%7C%20Payload%203%20%7C%20React%2019-lightgrey.svg)

> [!IMPORTANT]
> The package is ESM-only and targets Payload `>=3.95.0 <4.0.0` (React 19). Since version 4.0.0 slugs are unique by default, validation messages adapt to `fa` vs other locales, and `./schema` adds `@nexload-sdk/payload-schema` integration.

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

`@nexload-sdk/payload-fields` provides production-ready Payload CMS field factories, `beforeValidate` normalization hooks, and React 19 Admin UI components tailored for Persian and Iranian applications. It solves percent-encoded Unicode slugs, Gregorian-only admin datepickers, floating-point currency rounding, and repeated validation logic for Iranian mobile numbers, national codes, bank cards, Sheba/IBANs, and addresses. It is for Payload 3 teams building Persian or bilingual admin panels.

What it is not:

- Not a general schema compiler (pair with `@nexload-sdk/payload-schema` via `./schema` for Zod projection).
- Not a Lexical editor preset (use `@nexload-sdk/payload-editor`).
- Not an admin localization or logger preset (use `@nexload-sdk/payload-preset`).

## Philosophy

- **Canonical storage, localized display:** Slugs, phone numbers, national codes, and money are normalized to clean canonical values on write and formatted for humans in the Admin UI.
- **Integer-only money:** `moneyField` stores safe integer minor units (`IRR`, `IRT`, or a custom `{ code, label, fractionDigits }` currency definition) to eliminate floating-point drift.
- **Timezone-stable Jalali dates:** `dayOnly` and `monthOnly` dates store canonical noon (`12:00:00`) in `timeZone` (`Asia/Tehran` by default) so dates do not shift across browser timezones.
- **Explicit server/client isolation:** Field factories run in Node/Payload config while `"use client"` Admin components live behind `./admin/*` subpaths.

## Install

```bash
pnpm add @nexload-sdk/payload-fields
# or
npm install @nexload-sdk/payload-fields
# or
yarn add @nexload-sdk/payload-fields
# or
bun add @nexload-sdk/payload-fields
```

For optional `@nexload-sdk/payload-fields/schema` support:

```bash
pnpm add @nexload-sdk/payload-schema zod
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `payload` | `>=3.95.0 <4.0.0` | Required |
| `@payloadcms/ui` | `>=3.95.0 <4.0.0` | Required |
| `react` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | Required |
| `react-dom` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | Required |
| `@nexload-sdk/payload-schema` | `^4.0.0` | Optional (for `./schema`) |
| `zod` | `>=4.6.0 <5.0.0` | Optional (for `./schema`) |

## Quick start

```ts
import {
  iranAddressField,
  iranMobileField,
  jalaliDateField,
  jalaliDateRangeField,
  moneyField,
  nationalCodeField,
  payloadFieldsPlugin,
  slugField,
} from "@nexload-sdk/payload-fields";
import type { CollectionConfig } from "payload";

export const Customers: CollectionConfig = {
  slug: "customers",
  fields: [
    { name: "name", type: "text", required: true },
    ...slugField({ source: "name" }),
    jalaliDateField({ name: "birthDate", pickerAppearance: "dayOnly" }),
    jalaliDateRangeField({ start: "subscriptionStart", end: "subscriptionEnd" }),
    moneyField({ name: "credit", currency: "IRT", minMinorUnits: 0 }),
    iranMobileField({ name: "mobile", required: true }),
    nationalCodeField({ name: "nationalCode" }),
    iranAddressField({ recipient: false }),
  ],
};
```

Register `payloadFieldsPlugin()` in `payload.config.ts` if clients submit money as formatted strings or use custom slug generators.

## Usage

### Field catalog

| Factory | Stored Type | Canonical Value | Admin Component |
| --- | --- | --- | --- |
| `slugField(options)` | `text` + `checkbox` | URL-safe Unicode slug (`"کتاب"`, `"کتاب-2"`) | `SlugFieldComponent` |
| `jalaliDateField(options)` | `date` | ISO 8601 UTC instant | `JalaliDateFieldComponent` + `JalaliDateCell` |
| `jalaliDateRangeField(options)` | `row` (`startsAt`, `endsAt`) | Two ISO 8601 instants (`endsAt >= startsAt`) | `JalaliDateFieldComponent` + `JalaliDateCell` |
| `withJalaliTimestamps(fields, options)` | adds virtual `text` fields | Virtual `createdAtJalali` / `updatedAtJalali` | Standard read-only input |
| `moneyField(options)` | `number` | Safe integer minor units | `MoneyFieldComponent` + `MoneyCell` |
| `iranMobileField(options)` | `text` | `09XXXXXXXXX` (default) or `+989XXXXXXXXX` with `storage: "e164"` | `ValidatedTextFieldComponent` + `FormattedCell` |
| `iranLandlineField(options)` | `text` | `0XXXXXXXXXX` | `ValidatedTextFieldComponent` + `FormattedCell` |
| `nationalCodeField(options)` | `text` | 10-digit national code with checksum validation | `ValidatedTextFieldComponent` + `FormattedCell` |
| `legalIdField(options)` | `text` | 11-digit legal entity ID with checksum validation | `ValidatedTextFieldComponent` + `FormattedCell` |
| `postalCodeField(options)` | `text` | 10-digit postal code | `ValidatedTextFieldComponent` + `FormattedCell` |
| `bankCardField(options)` | `text` | 16-digit Luhn-checked card | `ValidatedTextFieldComponent` + `FormattedCell` |
| `shebaField(options)` | `text` | 26-char IBAN (`IR...`) with ISO 7064 validation | `ValidatedTextFieldComponent` + `FormattedCell` |
| `ltrTextField(options)` | `text` | Raw text with `nexload-ltr` class and optional `monospace` styling | Standard LTR text input |
| `sortOrderField(options)` | `number` | Non-negative integer (default `0`) | Sidebar number input |
| `iranAddressField(options)` | `group` | Province, city, line, postalCode, recipient | Native group with 31 provinces |
| `searchKeyField(options)` | `text` | Normalized Persian search key (`toSearchIndexText` of `sources`) | Hidden, read-only, indexed |

### Slug button and follow rule (`labels`, `regenerateOnSourceChange`)

The Admin shows the slug as text with one button. The button opens the input, and there it builds the slug from the source; it is switched off while the source gives no slug, for example an empty title. Typing or building takes the lock off, so the new slug survives the save and no longer follows the source. `labels` names the two actions.

A new document always builds its slug. Later, a locked slug follows its source, unless `regenerateOnSourceChange` is `false` or a function that returns `false`. The function gets the document as it was before the save (the latest draft):

```ts
...slugField({
  source: "title",
  regenerateOnSourceChange: (storedDocument) => !storedDocument.publishedAt,
  labels: {
    change: { fa: "تغییر لینک", en: "Change link" },
    generate: { fa: "ساخت خودکار از عنوان", en: "Build from the title" },
  },
}),
```

An update that does not send the lock, for example a partial update through the API, uses the stored one. So an unlocked slug stays as it is when only the title changes, and a new slug without the lock is stored. While the stored lock is on, a new slug is ignored: send `slugLock: false` with it. A duplicate copies an open lock too, so the copy does not follow its own title. `overrides: { lock: { hooks: { beforeDuplicate: [() => true] } } }` prevents that. `overrides: { lock: { disableDuplicate: true } }` does the same.

For Admin CSS, the text has the class `slug-field-component__text`.

### Jalali calendar (`calendarYearsAhead`)

The calendar opens on a click or with the down arrow key and ends with the current Jalali year. It opens below the input when it fits there in the window. It opens above only when it does not fit below and fits completely above, in the window and in a scroll box around the field, for example the sidebar; the page does not move. Every month shows six weeks, so its height never changes. A chosen day closes the calendar, and the further clicks of a double click on it do not reach the page. The focus goes back to the input; after a choice with a finger it goes to the box around the input, so a phone keeps its keyboard closed. `calendarYearsAhead` offers later years; it does not limit typed dates (use `max` for that):

```ts
jalaliDateField({ name: "deadline", pickerAppearance: "dayAndTime", calendarYearsAhead: 1 });
```

A read-only field is plain text. For Admin CSS, the parts are `jalali-date-field__control` (box around input and calendar), `__input`, `__calendar`, `__text` and `__clear`. The calendar floats; set `--jalali-date-calendar-position: static` where a container cuts it off, and it always stands below the input. `data-side` on `__calendar` is `below` or `above`, for example to put space between input and calendar:

```css
.jalali-date-field__calendar[data-side="below"] { margin-block-start: 8px; }
.jalali-date-field__calendar[data-side="above"] { margin-block-end: 8px; }
```

The Persian calendar comes from `@daypicker/persian` 10 with `react-day-picker` 10. Both are dependencies of this package, so the Admin field needs no extra install. For a Persian calendar in your own component, add both to your project:

```tsx
import { DayPicker } from "@daypicker/persian";
import "react-day-picker/style.css";
```

### Schema adapter (`@nexload-sdk/payload-fields/schema`)

Use `schemaFields` to define entities with `@nexload-sdk/payload-schema` and derive both Payload fields and Zod schemas:

```ts
import { defineEntity } from "@nexload-sdk/payload-schema";
import { schemaFields } from "@nexload-sdk/payload-fields/schema";

export const customerEntity = defineEntity({
  name: "Customer",
  fields: {
    mobile: schemaFields.iranMobile(),
    nationalCode: schemaFields.nationalCode(),
    price: schemaFields.money({ currency: "IRT" }),
    birthDate: schemaFields.jalaliDate({ nullable: true }),
    ...schemaFields.slug({ source: "name" }),
  },
});
```

### Persian search keys (`searchKeyField`)

`searchKeyField({ name, sources, localized? })` creates a hidden, read-only, indexed `text` field whose `beforeChange` hook computes `toSearchIndexText` from the configured `sources` (reading `siblingData` when the source key is present — so explicit `null` clears it — and falling back to `previousSiblingDoc` when absent so partial updates keep the key, while overwriting any client-supplied value). Because it resolves against `siblingData` / `previousSiblingDoc` (falling back to `originalDoc` only at the top level), it works at the top level or inside a group, array, named tab, or block.

```ts
import { toSearchQuery } from "@nexload-sdk/persian/text";
import { searchKeyField } from "@nexload-sdk/payload-fields/search";

// Collection config
fields: [
  { name: "title", type: "text" },
  { name: "sku", type: "text" },
  searchKeyField({ name: "searchKey", sources: ["title", "sku"] }),
];

// Querying with Payload Local API
const q = toSearchQuery(userInput);
if (q) {
  where.and.push({ searchKey: { like: q } });
}
```

> [!NOTE]
> **Limitations:**
> - **Localization:** When `localized: true` is set on `searchKeyField`, a change to a non-localized source field refreshes the search key only for the request locale. Keep all `sources` localized, or re-save each locale when a non-localized source changes.
> - **Sibling `beforeChange` hooks:** Payload runs sibling field `beforeChange` hooks concurrently, so `searchKeyField` reads each source's incoming value, not the value after that source's own `beforeChange` hook. The key is normalized by `toSearchIndexText` (letters, digits, diacritics, whitespace), so trimming or Persian normalization in the source does not matter; any other transform of a source must run in `beforeValidate` so the key sees the final value.

#### PostgreSQL `pg_trgm` + GIN migration

Payload `index: true` creates a B-tree index, which does not accelerate `%word%` substring `ILIKE` queries. In PostgreSQL, add a `pg_trgm` GIN index in a Payload migration (Payload runs migrations inside a transaction, so do not use `CONCURRENTLY` inside a migration):

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS products_search_key_trgm_idx
  ON products USING gin (search_key gin_trgm_ops);
```

For large tables in production, create the index with `CREATE INDEX CONCURRENTLY IF NOT EXISTS ...` via `psql` outside Payload migrations to avoid blocking writes.

#### Backfill workflow (expand, migrate, verify)

1. **Expand:** Deploy the collection with `searchKeyField(...)` and run migrations so new writes populate `searchKey`.
2. **Migrate:** Backfill existing rows in bounded, restartable batches per locale (e.g. `payload.find` + `payload.update` with `depth: 0`) so the `beforeChange` hook computes keys without locking the table.
3. **Verify:** Check that no active rows have a missing or stale `searchKey`, then switch search reads to query `searchKey`.

> [!NOTE]
> **SQLite caveat:** `toSearchQuery` escapes `\`, `%`, and `_` with `\`. PostgreSQL uses `\` as its default `LIKE`/`ILIKE` escape character, so wildcards match literally. SQLite has no default `ESCAPE` character, so the literal-wildcard guarantee is Postgres-only. On SQLite, a query containing `%`, `_` or `\` will not match when escaped, so SQLite users pass `toSearchQuery(userInput, { escape: false })` (accepting that those characters then act as wildcards).

## API

| Subpath | Key exports | Summary |
| --- | --- | --- |
| `@nexload-sdk/payload-fields` | All field factories, `withJalaliTimestamps`, `payloadFieldsPlugin`, `PAYLOAD_FIELDS_PLUGIN_ORDER`, `UNREADABLE_ENTRY`, `IRR`, `IRT`, `resolveCurrency`, `parseMoneyToMinorUnits`, `formatMoney`, `formatJalaliDate`, `toStoredJalaliInstant`, and option types | Main server/config entry |
| `@nexload-sdk/payload-fields/slug` | `slugField`, `formatSlug`, `SlugFieldOptions`, `SlugFieldResult`, `SlugFollowRule` | Standalone slug factory & formatter |
| `@nexload-sdk/payload-fields/search` | `searchKeyField`, `SearchKeyFieldOptions` | Hidden indexed Persian search key field |
| `@nexload-sdk/payload-fields/date` | `jalaliDateField`, `jalaliDateRangeField`, `withJalaliTimestamps`, `toStoredJalaliInstant`, `formatJalaliDate` | Standalone Jalali date utilities |
| `@nexload-sdk/payload-fields/money` | `moneyField`, `IRR`, `IRT`, `resolveCurrency`, `parseMoneyToMinorUnits`, `formatMoney` | Standalone money field & helpers |
| `@nexload-sdk/payload-fields/schema` | `schemaFields` | `@nexload-sdk/payload-schema` adapter |
| `@nexload-sdk/payload-fields/admin/slug-field` | `SlugFieldComponent` | Admin slug field UI |
| `@nexload-sdk/payload-fields/admin/jalali-date-field` | `JalaliDateFieldComponent` | Admin Jalali datepicker UI |
| `@nexload-sdk/payload-fields/admin/jalali-date-cell` | `JalaliDateCell` | List cell for Jalali dates |
| `@nexload-sdk/payload-fields/admin/money-field` | `MoneyFieldComponent` | Admin formatted money input |
| `@nexload-sdk/payload-fields/admin/money-cell` | `MoneyCell` | List cell for money values |
| `@nexload-sdk/payload-fields/admin/validated-text-field` | `ValidatedTextFieldComponent` | Admin input for Iranian text fields |
| `@nexload-sdk/payload-fields/admin/formatted-cell` | `FormattedCell` | List cell for Iranian text fields |

## Configuration

`payloadFieldsPlugin(options)` accepts:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `slugGenerators` | `Record<string, SlugGenerator>` | `undefined` | Named async slug generators invoked by the plugin's slug endpoint |
| `generateSlugAccess` | `SlugGenerationAccess` | `undefined` | Access predicate `{ req } => boolean \| Promise<boolean>` for slug generation |

The plugin sets `slug: "nexload-fields"` and `order: 900` (`PAYLOAD_FIELDS_PLUGIN_ORDER`).

## Runtime and compatibility

- **Module format:** ESM-only (`type: "module"`).
- **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
- **Runtime:** Field factories and `payloadFieldsPlugin` run in Node.js / Payload config. Admin components under `./admin/*` are React 19 `"use client"` components.
- **Browser bundles:** The factories load `payload` only when they refuse a value. The `browser` entry of `package.json` leaves it out of browser bundles, so shared code may import this package.
- **Payload version:** `payload` and `@payloadcms/ui` `>=3.95.0 <4.0.0` with React `~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`.
- **Bilingual validation:** Errors follow `req.i18n.language` / `useTranslation()` (`fa*` receives Persian; all other locales receive English).

## Caveats

> [!CAUTION]
> `payloadFieldsPlugin()` is **required** when money values are submitted via REST or Local API as strings (such as `"۱۲۳٬۴۵۶"` or `"123456"`). Payload core runs `parseFloat()` on number fields before field hooks run, which strips or corrupts Persian digits and separators; the plugin's `beforeOperation` hook normalizes strings to safe integers first. Plain numeric values work without the plugin. The hook is registered on collections and globals and normalizes money fields in blocks referenced by slug from `config.blocks`.

> [!WARNING]
> When the Admin date or money field cannot read the typed text, it sends the fixed word `UNREADABLE_ENTRY` (`"ناخوانا"`) instead. The field says at once, while somebody types, that it cannot read the text, and carries the class `error`. The server then refuses the save and names the field; the typed text stays visible while the field stays on the page. Payload mounts a field again after a tab change and when an array row moves; the input then shows «ناخوانا» or "Unreadable" instead of the typed text, and the form still holds the fixed word. Payload skips validation when it saves a draft (unless the collection or global sets `versions.drafts.validate: true`), and always for a field whose `admin.condition` fails. An unreadable date or amount is refused there as well, by the `beforeValidate` hook of the field, so an answer names one unreadable field at a time (measured on SQLite with Payload 3.86.0). Up to 4.2.0 such a save could store `NaN` as an amount. The money field shows a stored `NaN`, and any other number that is not a safe integer, as an amount that cannot be read; the next save from the Admin turns `NaN` into `null`, because JSON has no `NaN`.

> [!WARNING]
> Write a localized number or money field one locale at a time. Payload 3.90 and later refuses every `update` with `locale: "all"` in a collection that has such a field. The answer is `This field has an invalid input.`, also when the save does not touch the field and when the document has no amount. A plain Payload `number` field behaves the same. Reading with `locale: "all"` works.
>
> ```ts
> await payload.update({ collection: "products", id, data: { price: 7 }, locale: "fa" });
> await payload.update({ collection: "products", id, data: { price: 8 }, locale: "en" });
> ```

> [!WARNING]
> `slugField` is unique by default (`unique: true`), but automatic collision suffixing (`-2`, `-3`) only runs for top-level slug fields. For slugs nested inside arrays, groups, or named tabs, pass `unique: false` (otherwise database unique errors apply instead of suffixes).

> [!NOTE]
> `iranAddressField` and `jalaliDateRangeField` are not included in `@nexload-sdk/payload-fields/schema` in 4.0. Also, the plugin only sees collections and globals that exist when it runs. If another plugin with `order >= 900` adds money fields, place it before `payloadFieldsPlugin()` when it uses order 900, or give it an order below 900.

## Migration

### From 3.x to 4.0

1. **ESM-only & Payload 3.85+:** Package is strictly ESM-only and requires `payload` / `@payloadcms/ui` `>=3.85.0 <4.0.0` and React 19.
2. **Monorepo path:** Moved from `packages/refactoring/payload-fields` to `packages/payload-fields`.
3. **Unique slugs:** Resolve existing duplicate top-level slugs in your database before migrating, or pass `unique: false`.
4. **Jalali storage:** `dayOnly` and `monthOnly` dates store canonical noon in `timeZone` (`Asia/Tehran` by default).
5. **Bilingual messages:** Non-`fa` admin locales now receive English validation messages instead of Persian.
6. **Money strings:** Add `payloadFieldsPlugin()` if clients send money as strings.
7. **Import map:** Run `pnpm payload generate:importmap` after upgrading to refresh Admin component paths.

## Related packages

- [persian](../persian/README.md) — Core Persian/Iranian normalization and validation primitives
- [payload-schema](../payload-schema/README.md) — Canonical entity definitions used by `./schema`
- [payload-preset](../payload-preset/README.md) — Composed preset that includes `payloadFieldsPlugin()`

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/payload-fields/skills/`:

- `payload-fields-core` — `skills/payload-fields-core/SKILL.md`
- `payload-fields-iranian-fields` — `skills/payload-fields-iranian-fields/SKILL.md`
- `payload-fields-jalali-date` — `skills/payload-fields-jalali-date/SKILL.md`
- `payload-fields-money` — `skills/payload-fields-money/SKILL.md`
- `payload-fields-slug` — `skills/payload-fields-slug/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
