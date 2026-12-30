# @nexload-sdk/payload-fields

**Semantic Payload CMS field factories and Admin UI components for Unicode slugs, Jalali dates, integer money, and Iranian identity fields.**

[Documentation](https://gecut.github.io/nexload-sdk/packages/payload-fields/) · [API reference](https://gecut.github.io/nexload-sdk/packages/payload-fields/api/)

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payload-fields)](https://www.npmjs.com/package/@nexload-sdk/payload-fields)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Payload 3 | React 19](https://img.shields.io/badge/runtime-Node%20%7C%20Payload%203%20%7C%20React%2019-lightgrey.svg)

> [!IMPORTANT]
> The package is ESM-only and targets Payload `>=3.95.0 <4.0.0` (React 19). Version 5 refuses money text that it cannot read exactly, stores date text in the time zone of the field and never stores an empty slug. Read [From 4.x to 5.0](#from-4x-to-50) before you update.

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
- **Read exactly or refuse:** Text that is not clearly one amount or one date stops the save and names the field. It never becomes another amount or another day.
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

Register the plugin in `payload.config.ts`:

```ts
import { payloadFieldsPlugin } from "@nexload-sdk/payload-fields";
import { buildConfig } from "payload";

export default buildConfig({
  // ...
  plugins: [payloadFieldsPlugin({ jalaliDates: true })],
});
```

It is required when money can arrive as text, for slug generators and for `jalaliDates`. Then run `pnpm payload generate:importmap`.

## Usage

### Field catalog

| Factory | Stored Type | Canonical Value | Admin Component |
| --- | --- | --- | --- |
| `slugField(options)` | `text` + `checkbox` | URL-safe Unicode slug (`"کتاب"`, `"کتاب-2"`) | `SlugFieldComponent` |
| `jalaliDateField(options)` | `date` | ISO 8601 UTC instant | `JalaliDateFieldComponent` + `JalaliDateCell` + `JalaliDateFilter` |
| `jalaliDateRangeField(options)` | `row` (`startsAt`, `endsAt`) | Two ISO 8601 instants (`endsAt >= startsAt`) | `JalaliDateFieldComponent` + `JalaliDateCell` |
| `withJalaliDates(fields, options)` | changes no type | Existing `date` fields with the Jalali input, cell and list filter | The components of `jalaliDateField` |
| `withJalaliTimestamps(fields, options)` | adds virtual `text` fields | Virtual `createdAtJalali` / `updatedAtJalali` | Standard read-only input |
| `moneyField(options)` | `number` | Safe integer minor units | `MoneyFieldComponent` + `MoneyCell` + `MoneyFilter` |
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
| `searchKeyField(options)` | `text` | Normalized Persian search key (`toSearchIndexText` of `sources`) | Hidden, read-only, indexed unless `index: false` |

### Slug button and follow rule (`labels`, `regenerateOnSourceChange`)

The Admin shows the slug as text with one button. The button opens the input, and there it builds the slug from the source; it is switched off while the source gives no slug, for example an empty title. Typing or building takes the lock off, so the new slug survives the save and no longer follows the source. `labels` names the two actions.

A document without a slug builds one from its source: a new document, a draft that saved itself before it had a title, and a locale whose title comes later. After that, a locked slug follows its source, unless `regenerateOnSourceChange` is `false` or a function that returns `false`. The function gets the document as it was before the save (the latest draft):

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

With `drafts.autosave` use a function, not `false`: an autosave can send half a title, and with `false` the slug of that first title stays.

An update that does not send the lock, for example a partial update through the API, uses the stored one. So an unlocked slug stays as it is when only the title changes, and a new slug without the lock is stored. While the stored lock is on, a new slug is ignored: send `slugLock: false` with it. A duplicate copies an open lock too, so the copy does not follow its own title. `overrides: { lock: { hooks: { beforeDuplicate: [() => true] } } }` prevents that. `overrides: { lock: { disableDuplicate: true } }` does the same.

#### Free slug and no slug

- A top-level slug is unique. When another document has it, also one in the trash, the new one gets the first free number from `-2` to `-50`, and after that a random suffix such as `-3f9c1a7e`. One query finds it. An `afterRead` hook that changes the slug hides the taken numbers, so any taken slug then gets the random suffix.
- An update that keeps its slug runs no query. Two kinds of save look again, because the slug of a draft stands only in the versions: a save that publishes a draft, and a save of a draft through the Local API, a hook or GraphQL.
- The saves of one transaction never choose the same slug. So a bulk update can publish drafts with one title together: they get `news`, `news-2` and `news-3`.
- A localized slug is unique in each locale. A save that writes a draft into the document writes the slugs of all locales, so it looks for a free one in the others too, with one query for each. A publication in Persian can therefore add a number to the English slug.
- A duplicate builds its slugs from the titles and gets the next free number in each locale. A slug in a group or a row gets a random suffix. `overrides.slug.hooks.beforeDuplicate` replaces that.
- A write with `locale: "all"` treats each locale like a save of its own. One slug for a localized title comes from the default locale, or else from the first locale that gives one. That needs a localized field, not a [localized container](#localized-containers).
- Two requests at the same moment can still choose the same slug. The unique index then refuses one of them with a `ValidationError` at the slug. Run that save again.
- A slug is never `""`. A title without a letter or a digit (`"!!!"`) keeps the stored slug on an update and gives `null` on a create. A cleared slug is `null`. An old row keeps its `""` until its next save, so a query for a missing slug asks for both:

```ts
where: { or: [{ slug: { equals: null } }, { slug: { equals: "" } }] }
```

- The tests run on SQLite and PostgreSQL, where a unique index accepts many `null`. MongoDB can count `null` as a value, so test two documents without a slug there, or make the slug required.
- A `generator` that gives no slug answers `500`, as one that throws. The field shows the message below its button.

### Jalali calendar (`calendarYearsAhead`)

The calendar opens on a click or with the down arrow key and ends with the current Jalali year. It opens below the input when it fits there in the window. It opens above only when it does not fit below and fits completely above, in the window and in a scroll box around the field, for example the sidebar; the page does not move. Every month shows six weeks, so its height never changes. A chosen day closes the calendar, and the further clicks of a double click on it do not reach the page. The focus goes back to the input; after a choice with a finger it goes to the box around the input, so a phone keeps its keyboard closed. `calendarYearsAhead` offers later years; it does not limit typed dates (use `max` for that):

```ts
jalaliDateField({ name: "deadline", pickerAppearance: "dayAndTime", calendarYearsAhead: 1 });
```

The calendar offers no day outside `min` and `max`. A time can still lie outside a bound within its day; the save names that. The input reads Jalali text only: `1404/07/02` or `1404-7-2`, with a time for `dayAndTime`, in any digits. A Gregorian date such as `2025-09-24` is unreadable there. A read-only field is plain text.

The Persian calendar comes from `@daypicker/persian` 10 with `react-day-picker` 10. Both are dependencies of this package, so the Admin field needs no extra install. For a Persian calendar in your own component, add both to your project:

```tsx
import { DayPicker } from "@daypicker/persian";
import "react-day-picker/style.css";
```

### Text of a date

The Admin sends ISO text with `Z`. A client of the API can also send date text. It belongs to `timeZone` of the field (`Asia/Tehran` by default), never to the time zone of the server:

| `pickerAppearance` | Text | Stored |
| --- | --- | --- |
| `dayOnly` | `"2025-09-24"`, `"2025-09-24T23:30"` | `2025-09-24T08:30:00.000Z` |
| `dayOnly` | `"1404/07/02"`, `"1404/7/2"`, `"1404-07-02"`, `"۱۴۰۴-۰۷-۰۲"` | `2025-09-24T08:30:00.000Z` |
| `monthOnly` | `"2025-10-10"`, `"1404-07-18"` | `2025-09-23T08:30:00.000Z`, the first of Mehr |
| `dayAndTime` | `"2025-09-24T10:00"`, `"1404/07/02 10:00"` | `2025-09-24T06:30:00.000Z` |
| `dayAndTime` | `"2025-09-24"`, `"1404/07/02"` | `2025-09-23T20:30:00.000Z`, the start of the day |
| `dayOnly`, `dayAndTime` | `"2025-09-24T10:00:00.000Z"` | `2025-09-24T10:00:00.000Z`, not changed |
| `dayOnly`, `dayAndTime` | `"2025-09-24T10:00:00+02:00"` | `2025-09-24T10:00:00+02:00`, not changed; the database holds the instant |
| `dayOnly`, `dayAndTime` | `""`, `" "` | `null` |
| `dayOnly`, `dayAndTime` | `"2025/09/24"`, `"1404-13-01"`, `"1404/07/02 25:00"`, `"soon"` | refused |

- Invisible marks, such as U+200E and U+200F in text from a right-to-left page, do not count.
- A Gregorian date needs dashes. Slashes are Jalali, in the years 1200 to 1599 only.
- A Jalali date with a time needs slashes. `"1404-07-02 10:00"` has the form of an ISO date-time, so it is a day of the Gregorian year 1404.

`min` and `max` take the same text. Without a time they allow the whole day, also with `dayAndTime`, and with `monthOnly` the whole month. With `dayAndTime` a time makes an exact end; `dayOnly` and `monthOnly` ignore it. With `Z` or an offset a bound is one exact instant. The factory throws `Invalid Jalali date bounds.` for text that is no date, for `"1404-07-02 10:00"`, and when `min` is after `max`.

```ts
jalaliDateField({ name: "day", min: "1404/01/01", max: "1404/12/29" }); // both days are allowed
jalaliDateField({ name: "opensAt", pickerAppearance: "dayAndTime", min: "2025-09-24T10:00" });
```

### Jalali dates everywhere (`jalaliDates`, `withJalaliDates`)

`payloadFieldsPlugin({ jalaliDates: true })` gives every date of the config the Jalali input, cell and list filter: collections with `createdAt`, `updatedAt` and `deletedAt`, globals, shared blocks, and what earlier plugins added. It adds no field, column or index. `withJalaliDates(fields, options)` does the same for one list of fields, without timestamps.

```ts
payloadFieldsPlugin({
  jalaliDates: {
    timeZone: "Asia/Tehran",
    display: { digits: "persian" },
    // Called for each date field: `false` leaves it as it is.
    field: ({ name }) => (name === "importedAt" ? false : name === "deadline" ? { pickerAppearance: "dayAndTime" } : undefined),
  },
});
```

- The appearance comes from `admin.date.pickerAppearance`. Without one it is `dayOnly`, and `dayAndTime` for the timestamps.
- These stay as they are: a component that the field sets itself, a field of a factory of this package, a field with `timezone`, a date in a block of a rich text, and the collections that Payload adds itself, for example its jobs.
- Date text that a client sends to such a field is read as in [Text of a date](#text-of-a-date). Before, Payload stored it in the time zone of the server.
- `minDate` and `maxDate` of `admin.date` limit the calendar. They do not stop a save, as in Payload.

### Jalali list filter

`jalaliDateField` (except `timeOnly`) and the converted dates have a list filter with the input and calendar of the field. Run `pnpm payload generate:importmap` after the update: until then Payload cannot find the component and shows its own filter.

- The filter reads the Jalali text that the field reads. It also takes Gregorian text with dashes, which the input of the field refuses: `2025-09-24`, and `2025-09-24 10:00` for `dayAndTime`. For `dayOnly` and `monthOnly` it ignores a time after the day.
- A day stands for its right edge: "greater than or equal" and "less than" use its first millisecond, "greater than" and "less than or equal" its last one, in the time zone of the field.
- For `dayAndTime`, "equals" and "in" need a time as well. Use a range for `createdAt` and other timestamps.
- "Equals" on a `dayOnly` field finds the whole UTC day, so also a date that Payload's own picker stored. "In" takes days with a comma between them. It finds the instants that this package and Payload's picker store, and no other time of that day.
- Use a range also for a converted `monthOnly` field and for dates from an import.
- Payload shows a field filter only for top-level fields. A date in a row, tab or group, and so both dates of `jalaliDateRangeField`, keeps Payload's Gregorian filter. `admin.disableListFilter: true` removes it.
- `overrides.admin.components.Filter` replaces the filter of the factory.

### Text of an amount

An amount in the API is a number of minor units. With `payloadFieldsPlugin()` a client can send it as text too:

| Text | Stored |
| --- | --- |
| `"125000"`, `"125,000"`, `"125 000"` | `125000` |
| `"۱۲۵٬۰۰۰"`, `"۱۲۵،۰۰۰"` | `125000` |
| `"125,000.00"` | `125000` |
| `"-125,000"`, `"−۱۲۵٬۰۰۰"` | `-125000`, with `allowNegative` |
| `""`, `" "` | `null` |
| `"1,250.50"` | `1250.5` before validation, which then refuses the fraction |
| `"125,5"`, `"1,2,3"`, `"12,34"`, `"1234,567"` | refused: a separator stands between groups of three digits |
| `"125,000 تومان"`, `"125هزار"`, `"125_000"`, `"1e5"`, `"+125"` | refused |

- Without the plugin Payload cuts the text before any hook of the field runs: `"125,000"` is stored as `125`.
- Payload skips the validation of a draft (unless `versions.drafts.validate` is `true`), so a draft can hold the fraction `1250.5`. The other refusals work in a draft too.
- Send `blockType` with each row of a `blocks` field. A row without it is read only where every block that has the name uses it as an amount. Elsewhere Payload can still cut the text.
- The plugin does not read money in the blocks of a rich text. Send numbers there.
- `parseMoneyToMinorUnits(text, currency)` reads text by the same rules. It throws a `TypeError` for text that is no amount and a `RangeError` for too many decimals or an unsafe number. Its text holds major units: `"12.5"` in a currency with two decimals is `1250`.

In your own input, `null` from `parseNumber` or a thrown error can mean "not finished yet". Keep the text, show the error when the focus leaves the input, and block the save until the text can be read. The Admin fields do the same: the message comes after the press or the key that leaves the field, or at once for a character that no amount or date has. The form holds `UNREADABLE_ENTRY` until then.

`digits: "latin"` in `display` gives Latin digits. A `locale` that you set brings its own digits and wins. In the Admin input a locale whose numbers cannot be read back, such as `de-DE`, falls back to the digits of `digits`.

An `IRR` field with `displayCurrency: "IRT"` shows and reads one decimal in the input, so `12,345` rials are `1,234.5` toman. The list cell rounds.

### Money list filter

The list filter reads an amount like the input of the field, in the currency that the list shows: `1250` finds 12,500 stored rials with `displayCurrency: "IRT"`, and `12.50` finds 1250 cents. The empty input names the currency. Run `pnpm payload generate:importmap` after the update: until then Payload shows its own filter, which compares the text with the stored minor units.

- "In" takes amounts with a comma and a space, or a semicolon, between them: `1,250, 2,000`.
- An amount that the field cannot store, such as `12505` rials in a toman field, is unreadable. The message comes after the press or the key that leaves the input.
- The list cell rounds, and the filter does not: `1,234` toman does not find 12,345 rials.
- Payload shows a field filter only for top-level fields. An amount in any container keeps Payload's filter, which takes minor units of the stored currency: a group, a tab, a `row` or a `collapsible`, with or without a name. `admin.disableListFilter: true` removes it.
- `overrides.admin.components.Filter` replaces the filter of the factory.

### Copies of a unique number

A duplicate leaves a unique field of these factories empty, because no two documents may hold one number. A required one refuses the copy with "This field is required.": send a new value in the `data` of the duplicate, or set `disableDuplicate: true` on the collection. `overrides.hooks.beforeDuplicate` replaces that. `ltrTextField` keeps the rule of Payload, which adds " - Copy" to a unique text.

### Admin CSS

`admin.className`, `admin.style` and `admin.width` in `overrides` reach the outer element of the slug, date, money and Iranian text fields, and `admin.placeholder` reaches the input. All components follow the direction of the panel, right to left and left to right.

| Part | Classes |
| --- | --- |
| Amount | `money-field`, `money-field__text` (locked by config or permission), `money-field__currency`, `money-field__error` |
| Date | `jalali-date-field`, `jalali-date-field__control` (box around input and calendar), `jalali-date-field__input`, `jalali-date-field__calendar`, `jalali-date-field__text` (locked), `jalali-date-field__clear`, `jalali-date-field__error` |
| Date filter | `jalali-date-filter`, `jalali-date-filter__error` |
| Amount filter | `money-filter`, `money-filter__error` |
| Slug | `slug-field-component`, `slug-field-component__control` (text or input with the button), `slug-field-component__text`, `slug-field-component__error` |

- The input of an amount and the currency stay direct children of `.money-field`, and the messages direct children of their field. A message stands between the label and the input.
- A locked Iranian text field stays an input, which is disabled. A locked amount, date and slug are text. While the form loads or saves, the input of an amount or a date stays and is read-only.
- The calendar style lies in the cascade layer `payload-default`, next to Payload's own. Any style of yours without a layer, or in a later layer, wins.
- The calendar floats. Set `--jalali-date-calendar-position: static` where a container cuts it off, and it always stands below the input. `data-side` on the calendar is `below` or `above`:

```css
.jalali-date-field__calendar[data-side="below"] { margin-block-start: 8px; }
.jalali-date-field__calendar[data-side="above"] { margin-block-end: 8px; }
```

A cell in the first column of a list follows Payload: on the page it opens the document, in a drawer it chooses the row.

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

`minLength` and `maxLength` of `schemaFields.ltrText` count UTF-16 units, as Payload does: an emoji counts two. The schema takes them from `overrides` too.

### Persian search keys (`searchKeyField`)

`searchKeyField({ name, sources, localized?, index? })` creates a hidden, read-only `text` field, indexed by default, whose `beforeChange` hook computes `toSearchIndexText` from the configured `sources` (reading `siblingData` when the source key is present — so explicit `null` clears it — and falling back to `previousSiblingDoc` when absent so partial updates keep the key, while overwriting any client-supplied value). Because it resolves against `siblingData` / `previousSiblingDoc` (falling back to `originalDoc` only at the top level), it works at the top level or inside a group, array, named tab, or block.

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
> - **Localization:** When `localized: true` is set on `searchKeyField`, a change to a non-localized source field refreshes the search key only for the request locale. Keep all `sources` localized, or re-save each locale when a non-localized source changes. With `locale: "all"` a localized key gets the text of each locale, and any other key gets the texts of all locales. A save in one locale gives a key that is not localized only the text of that locale.
> - **Sibling `beforeChange` hooks:** Payload runs sibling field `beforeChange` hooks concurrently, so `searchKeyField` reads each source's incoming value, not the value after that source's own `beforeChange` hook. The key is normalized by `toSearchIndexText` (letters, digits, diacritics, whitespace), so trimming or Persian normalization in the source does not matter; any other transform of a source must run in `beforeValidate` so the key sees the final value.

#### Index on PostgreSQL

`index: true`, the default, creates a B-tree index. It has two limits:

- It does not speed up `like`, which is `ILIKE '%word%'`.
- One row of it holds 2,704 bytes, some 1,300 Persian characters. The save of a longer key can fail.

Set `index: false` for long sources, such as a description, and add a `pg_trgm` GIN index in a Payload migration in its place. Payload runs migrations inside a transaction, so do not use `CONCURRENTLY` there:

```ts
searchKeyField({ name: "searchKey", sources: ["title", "description"], index: false });
```

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS products_search_key_trgm_idx
  ON products USING gin (search_key gin_trgm_ops);
```

For large tables in production, create the index with `CREATE INDEX CONCURRENTLY IF NOT EXISTS ...` via `psql` outside Payload migrations to avoid blocking writes.

#### Backfill workflow (expand, migrate, verify)

1. **Expand:** Deploy the collection with `searchKeyField(...)` and run migrations so new writes populate `searchKey`.
2. **Migrate:** Save existing rows in bounded, restartable batches, once for each locale when the key is `localized`, so the hook computes each key:

   ```ts
   await payload.update({ collection: "products", id, data: {}, locale, depth: 0 });
   ```

3. **Verify:** Check that no active rows have a missing or stale `searchKey`, then switch search reads to query `searchKey`.

> [!CAUTION]
> In a collection with drafts, such an update writes the newest version into the document. A published document that has a newer draft would lose its publication. Read each document with `draft: true` first and skip it when its `_status` is `draft`: its next publication writes the key.

#### Rebuild stored keys after an update

A new major version of `@nexload-sdk/persian` can change the keys. Version 5 of this package brings such a change: `آ`, `ؤ`, `ئ`, `ة` and similar letters now have one simple form in a key. Until a stored key is rebuilt, a search with one of these letters can miss its row.

1. Deploy the new version to every service that writes keys or builds queries, and wait until no old instance runs. An old service does not find a rebuilt key.
2. Rebuild the keys. On PostgreSQL one statement is enough. It saves no document, so drafts, dates and hooks stay out of it:

   ```sql
   UPDATE products
   SET search_key = btrim(regexp_replace(translate(search_key,
     U&'\0622\0623\0625\0671\0624\0626\0629\06C0\0640',
     U&'\0627\0627\0627\0627\0648\06CC\0647\0647'), ' +', ' ', 'g'))
   WHERE search_key ~ U&'[\0622-\0626\0629\0640\0671\06C0]';
   ```

   A `localized` key is in the table `products_locales`. With `versions`, run it for `_products_v` and `_products_v_locales` too, where the column is `version_search_key`. For a large table, add a range of `id` and run it in batches.

   On another database, save the documents as in the step **Migrate** above, once for each locale of a `localized` key.
3. Check that each stored key equals `toSearchIndexText(...)` of its sources.

> [!NOTE]
> **SQLite caveat:** `toSearchQuery` escapes `\`, `%`, and `_` with `\`. PostgreSQL uses `\` as its default `LIKE`/`ILIKE` escape character, so wildcards match literally. SQLite has no default `ESCAPE` character, so the literal-wildcard guarantee is Postgres-only. On SQLite, a query containing `%`, `_` or `\` will not match when escaped, so SQLite users pass `toSearchQuery(userInput, { escape: false })` (accepting that those characters then act as wildcards).

## API

| Subpath | Key exports | Summary |
| --- | --- | --- |
| `@nexload-sdk/payload-fields` | All field factories, `withJalaliDates`, `withJalaliTimestamps`, `payloadFieldsPlugin`, `PAYLOAD_FIELDS_PLUGIN_ORDER`, `UNREADABLE_ENTRY`, `IRR`, `IRT`, `resolveCurrency`, `parseMoneyToMinorUnits`, `formatMoney`, `formatJalaliDate`, `toStoredJalaliInstant`, and option types | Main server/config entry |
| `@nexload-sdk/payload-fields/slug` | `slugField`, `formatSlug`, `SlugFieldOptions`, `SlugFieldResult`, `SlugFollowRule` | Standalone slug factory & formatter |
| `@nexload-sdk/payload-fields/search` | `searchKeyField`, `SearchKeyFieldOptions` | Hidden Persian search key field |
| `@nexload-sdk/payload-fields/date` | `jalaliDateField`, `jalaliDateRangeField`, `withJalaliDates`, `withJalaliTimestamps`, `toStoredJalaliInstant`, `formatJalaliDate` | Standalone Jalali date utilities |
| `@nexload-sdk/payload-fields/money` | `moneyField`, `IRR`, `IRT`, `resolveCurrency`, `parseMoneyToMinorUnits`, `formatMoney` | Standalone money field & helpers |
| `@nexload-sdk/payload-fields/schema` | `schemaFields` | `@nexload-sdk/payload-schema` adapter |
| `@nexload-sdk/payload-fields/admin/slug-field` | `SlugFieldComponent` | Admin slug field UI |
| `@nexload-sdk/payload-fields/admin/jalali-date-field` | `JalaliDateFieldComponent` | Admin Jalali datepicker UI |
| `@nexload-sdk/payload-fields/admin/jalali-date-cell` | `JalaliDateCell` | List cell for Jalali dates |
| `@nexload-sdk/payload-fields/admin/jalali-date-filter` | `JalaliDateFilter` | List filter for Jalali dates |
| `@nexload-sdk/payload-fields/admin/money-field` | `MoneyFieldComponent` | Admin formatted money input |
| `@nexload-sdk/payload-fields/admin/money-cell` | `MoneyCell` | List cell for money values |
| `@nexload-sdk/payload-fields/admin/money-filter` | `MoneyFilter` | List filter for money values |
| `@nexload-sdk/payload-fields/admin/validated-text-field` | `ValidatedTextFieldComponent` | Admin input for Iranian text fields |
| `@nexload-sdk/payload-fields/admin/formatted-cell` | `FormattedCell` | List cell for Iranian text fields |

## Configuration

`payloadFieldsPlugin(options)` accepts:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `slugGenerators` | `Record<string, SlugGenerator>` | `undefined` | Named async slug generators invoked by the plugin's slug endpoint |
| `generateSlugAccess` | `SlugGenerationAccess` | `undefined` | Access predicate `{ req } => boolean \| Promise<boolean>` for slug generation |
| `jalaliDates` | `boolean \| JalaliDatesOptions` | `false` | Jalali input, cell and list filter for every date of the config: `{ timeZone, display, field }` |

The plugin sets `slug: "nexload-fields"` and `order: 900` (`PAYLOAD_FIELDS_PLUGIN_ORDER`).

## Runtime and compatibility

- **Module format:** ESM-only (`type: "module"`).
- **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
- **Runtime:** Field factories and `payloadFieldsPlugin` run in Node.js / Payload config. Admin components under `./admin/*` are React 19 `"use client"` components.
- **Browser bundles:** The factories load `payload` only when they refuse a value. The `browser` entry of `package.json` leaves it out of browser bundles, so shared code may import this package. A server bundle still holds the part of `payload` behind that import, unless `payload` is external there.
- **Payload version:** `payload` and `@payloadcms/ui` `>=3.95.0 <4.0.0` with React `~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`.
- **Bilingual validation:** Errors follow `req.i18n.language` / `useTranslation()` (`fa*` receives Persian; all other locales receive English).

## Caveats

> [!CAUTION]
> `payloadFieldsPlugin()` is **required** when money arrives as text through REST or the Local API. Payload runs `parseFloat()` on number fields before the hooks of a field, so `"125,000"` would be stored as `125`. The hook of the plugin reads the text first, in collections, globals and blocks referenced by slug from `config.blocks`. Numbers work without the plugin. See [Text of an amount](#text-of-an-amount).

> [!WARNING]
> When the Admin date or money field cannot read the typed text, the form holds the fixed word `UNREADABLE_ENTRY` (`"ناخوانا"`) in its place, and the server refuses the save and names the field. The typed text stays visible while the field stays on the page. Payload mounts a field again after a tab change and when an array row moves; the input then shows «ناخوانا» or "Unreadable".
>
> Payload skips validation when it saves a draft and always for a field whose `admin.condition` fails. An unreadable date or amount is refused there as well, by the `beforeValidate` hook of the field. That has three limits:
>
> - An answer names one unreadable field at a time.
> - Up to 4.2.0 such a save could store `NaN` as an amount. It stays until somebody enters an amount, also when unreadable text is typed over it. The Admin shows it as unreadable, and a save from the Admin turns it into `null`, because JSON has no `NaN`.
> - Payload does not restore a version that holds such a value as a draft.

> [!WARNING]
> Write a localized number or money field one locale at a time. Payload 3.90 and later refuses every `update` with `locale: "all"` in a collection that has such a field. The answer is `This field has an invalid input.`, also when the save does not touch the field and when the document has no amount. A plain Payload `number` field behaves the same. Reading with `locale: "all"` works.
>
> ```ts
> await payload.update({ collection: "products", id, data: { price: 7 }, locale: "fa" });
> await payload.update({ collection: "products", id, data: { price: 8 }, locale: "en" });
> ```

> [!WARNING]
> `slugField` is unique by default (`unique: true`), but a taken slug gets a suffix only in a top-level slug field. For slugs nested inside arrays, groups, or named tabs, pass `unique: false` (otherwise database unique errors apply instead of suffixes).

> [!NOTE]
> `iranAddressField` and `jalaliDateRangeField` are not included in `@nexload-sdk/payload-fields/schema`. Also, the plugin only sees collections and globals that exist when it runs. If another plugin with `order >= 900` adds money fields or dates, place it before `payloadFieldsPlugin()` when it uses order 900, or give it an order below 900.

### Localized containers

`locale: "all"` works with a localized field, also in a plain group or in rows. It does not work with a localized container such as `{ type: "group", localized: true, fields: [...] }` or a localized tab with a name: Payload then does not run the hooks of the inner fields for each locale. The values are stored as they came, without an error. A mobile keeps the text of the client, and a slug or a search key stays `null`. Write one locale at a time, or localize the fields instead of the container:

```ts
await payload.update({ collection: "branches", id, data: { contact: { mobile: "+98 912 345 6789" } }, locale: "fa" });
await payload.update({ collection: "branches", id, data: { contact: { mobile: "+98 912 345 6780" } }, locale: "en" });
```

Payload 3.97 refuses a localized array or localized blocks in such a write with `This field has an invalid input.`.

## Migration

### From 4.x to 5.0

The [migration guide](https://gecut.github.io/nexload-sdk/packages/payload-fields/guides/#migration-to-50) has each change with an example.

1. **Update together:** `payload-fields` 5, `payload-schema` 4 and `persian`, on Payload 3.95 or later. Then run `pnpm payload generate:importmap` for the list filter.
2. **Money text:** a client that sends `"125,000 تومان"`, `"125,5"` or a fraction now gets a refusal at the field. Before, a wrong amount was stored. Send a number, or text of [this form](#text-of-an-amount).
3. **Money in your own code:** `parseMoneyToMinorUnits("125,5", "IRT")` throws. Do not strip separators before the call.
4. **`digits: "latin"`** in `display` of a money field now has an effect. Remove it where Persian digits must stay.
5. **Date text:** text without an offset is read in the time zone of the field, `"1404-07-02"` is a Jalali day, and `"2025/09/24"` is refused. See [the table](#text-of-a-date).
6. **Bounds:** without a time a bound now allows its whole day, or its whole month with `monthOnly`. Look at each `min` and `max`:
   - `max: "2025-09-24"` refused that day with `dayOnly`, and everything after 00:00 of it with `dayAndTime` and `timeOnly`. Now the whole day is allowed. Remove a day that you added to a `dayOnly` bound. Write the time for an exact end: `max: "2025-09-24T00:00"`.
   - `min: "2025-09-24"` with `monthOnly` refused Mehr, which began a day before. Now it allows that month.
   - `dayOnly` and `monthOnly` ignore a time in a bound.
   - Write Gregorian bounds with dashes: `"2025/09/24"` throws.
7. **Slug:** look for `null` next to `""`, and accept a random suffix after `-50`.
8. **Search keys:** [rebuild the stored ones](#rebuild-stored-keys-after-an-update), after every service runs the new version.
9. **Admin CSS:** a locked amount is text, `money-field__text`, not an input. The unreadable message stands above the input. The date input has the direction of the panel, and the calendar style lies in a layer. You can remove rules that worked around these.
10. **`schemaFields.ltrText`:** raise `maxLength` where people write emoji up to the limit.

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
