# @nexload-sdk/persian

**Zero-dependency Persian and Iranian utilities for digits, text, identity, banking, money, Jalali dates, and provinces.**

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/persian)](https://www.npmjs.com/package/@nexload-sdk/persian)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Bun | Edge | Browser](https://img.shields.io/badge/runtime-Node%20%7C%20Bun%20%7C%20Edge%20%7C%20Browser-lightgrey.svg)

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
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/persian` is an isomorphic toolkit for normalizing, validating, and formatting Persian text and Iranian domain values (digits, mobile and landline numbers, national codes, legal IDs, postal codes, bank cards, Sheba/IBAN, IRR/IRT money, Jalali dates, relative time, and Iranian provinces). It solves recurring localization bugs caused by mixed Persian/Arabic/Latin characters, invisible Unicode marks, floating-point currency math, and browser `Intl` calendar inconsistencies. It is for frontend forms, BFF APIs, and CMS backends serving Iranian users.

What it is not:

- Not a React UI component library or datepicker widget (see `@nexload-sdk/payload-fields` for Payload Admin UI).
- Not a city/county database; `geo` provides the 31 Iranian provinces only.
- Not a live banking or KYC verification service; card and Sheba checks validate format, checksums, and researched BIN/code tables offline.

## Philosophy

- **Normalize, store canonical, format on output:** Validators accept messy user input (Persian/Arabic digits, spaces, dashes, invisible characters) and emit strict ASCII canonical forms for storage.
- **Zero-dependency core:** Every subpath except `./zod` ships with zero runtime dependencies so bundles stay small in browsers and Edge runtimes.
- **Deterministic Jalali math:** Calendar conversions use pure arithmetic rather than `Intl` Persian calendar implementations, avoiding runtime/locale drift.
- **Explicit error reasons:** Validators return `{ ok: true, value } | { ok: false, reason }` paired with Persian message maps instead of throwing on bad user input.

## Install

```bash
pnpm add @nexload-sdk/persian
# or
npm install @nexload-sdk/persian
# or
yarn add @nexload-sdk/persian
# or
bun add @nexload-sdk/persian
```

If you use the `@nexload-sdk/persian/zod` subpath:

```bash
pnpm add zod
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `zod` | `>=4.6.0 <5.0.0` | Optional (required only for `@nexload-sdk/persian/zod`) |

## Quick start

```ts
import { formatIranMobile, validateIranMobile } from "@nexload-sdk/persian/mobile";

const result = validateIranMobile("۰۹۱۲۳۴۵۶۷۸۹");

if (result.ok) {
  const canonical = result.value; // "09123456789"
  const display = formatIranMobile(canonical); // "0912 345 6789"
  console.log(canonical, display);
}
```

## Usage

### Digits and numbers

```ts
import { formatNumber, normalizeNumberText, parseNumber } from "@nexload-sdk/persian/digits";

const amount = parseNumber("۱۲٬۳۴۵"); // 12345
const display = formatNumber(amount); // "۱۲٬۳۴۵"
const text = normalizeNumberText("۱٬۲۳۴٫۵۰"); // "1234.50"
const minutes = formatNumber(5, { minimumIntegerDigits: 2 }); // "۰۵"
const forMachines = formatNumber(-1234, { digits: "latin", grouping: false }); // "-1234"
```

`parseNumber`, `normalizeNumberText` and `parseMoney` read the text of one number by the same rules:

| Part | Accepted |
| --- | --- |
| Digits | Persian, Arabic-Indic and ASCII |
| Sign | None, or one of `-`, `−` (U+2212) and `–` (U+2013) before the digits. `+` is refused |
| Group separator | `٬`, `,`, `،` or one space character, also a no-break or a thin space. They can be mixed |
| Groups | The first has one to three digits and does not start with `0`. Each later group has exactly three |
| Decimal point | `.` or `٫`, once, with a digit on both sides |
| Ignored | Invisible marks, and whitespace around the text and after the sign |

All other text gives `null`:

```ts
parseNumber("1,250"); // 1250, never 1.25
parseNumber("125,5"); // null: a comma is no decimal point
parseNumber("0,125"); // null
parseNumber("125,00"); // null: the last group is not finished
parseNumber("125\n300"); // null: a tab or a line break separates two numbers
```

An input that parses on each key gets `null` while the person is still typing `125,000`. Keep the raw text in the input and treat `null` as "not finished": show the error when the field loses focus or the person submits, and block the save while the text gives `null`. Never save the last good value in its place: for `125,5` that is 125, for `125,0000` it is 125000. An empty text gives `null` too, so check for it first when the field is optional.

`parseNumber` returns a `number` and gives `null` beyond the safe integers. `normalizeNumberText` returns the text itself, `-?\d+(\.\d+)?` in ASCII with every written digit. Use it for a decimal library, a `bigint` or a `numeric` column.

`formatNumber` accepts finite numbers with absolute value below `1e21`; strings are parsed via `parseNumber`. Invalid input throws `RangeError`. A negative Persian number starts with U+200E and `−` (U+2212), so that the sign stays on the left of the digits in right-to-left text; `parseNumber` reads it back. A number that is shown as zero has no sign. Pass `digits: "latin"` for text that a machine reads, such as a file, a URL or an API field: it uses `-`, `,` and `.`.

### Text normalization, search, and slugs

```ts
import {
  escapeLikePattern,
  normalizePersianText,
  slugify,
  toSearchIndexText,
  toSearchKey,
  toSearchQuery,
} from "@nexload-sdk/persian/text";

const text = normalizePersianText("كالا ۱۲۳"); // "کالا ۱۲۳"
const key = toSearchKey(text); // "کالا 123"
const indexed = toSearchIndexText("می‌توان", "۱۲"); // "می توان میتوان 12"
const query = toSearchQuery("100% تحرير"); // "100\\% تحریر"
const escaped = escapeLikePattern("50%_off"); // "50\\%\\_off"
const slug = slugify("کتاب فارسی"); // "کتاب-فارسی"
```

`toSearchKey`, `toSearchQuery` and `toSearchIndexText` give one key for the spellings that people use for the same word. Do not show a key to a person. `normalizePersianText` and `slugify` keep these letters.

| Letter | In the key | Example |
| --- | --- | --- |
| `أ`, `إ`, `ٱ`, `آ` | `ا` | `آینه` and `اینه` |
| `ؤ` | `و` | `مؤسسه` and `موسسه` |
| `ئ` | `ی` | `پائیز` and `پاییز` |
| `ۀ`, `ة` | `ه` | `خانۀ` and `خانه` |
| `ـ` (kashida) | removed | `سـلام` and `سلام` |

`زكاة` and `زکات` keep different keys, because `ة` becomes `ه`, its usual reading in Persian names.

**Rebuild stored keys** when you upgrade from version 1. An old key holds the old letters, so until it is rebuilt a query with one of these letters can miss its row.

1. Deploy the new version to every service that writes keys or builds queries, and wait until no old instance runs. Do this before step 2: an old service still searches for `آینه` and does not find the rebuilt key `اینه`.
2. Recompute every stored key in bounded batches that can restart. Do the same for an external search index. For a `searchKeyField` of `@nexload-sdk/payload-fields`, use the SQL statement in the README of that package. Do not save each document again to rebuild its key: in a collection with drafts, an empty update of a published document that has a newer draft writes the draft into the document and unpublishes it.
3. Check that no old key is left: each stored key equals `toSearchIndexText(...)` or `toSearchKey(...)` of its source values.

`toSearchQuery` escapes `\`, `%`, and `_` with `\`, which matches literally in PostgreSQL `ILIKE` queries (where `\` is the default `ESCAPE` character). SQLite has no default `ESCAPE` character, so the literal-wildcard guarantee is Postgres-only. On SQLite, a query containing `%`, `_` or `\` will not match when escaped; SQLite users pass `{ escape: false }` (those characters then act as wildcards). `maxTokens` must be a positive integer, otherwise `toSearchQuery` throws a `TypeError`.

```ts
toSearchQuery("100%", { escape: false }); // "100%"
```

### Mobile and identity

```ts
import { toE164Mobile, validateIranMobile } from "@nexload-sdk/persian/mobile";
import { normalizeIranLandline, normalizePostalCode, validateNationalCode } from "@nexload-sdk/persian/identity";

const mobile = validateIranMobile("۰۹۱۲۳۴۵۶۷۸۹"); // { ok: true, value: "09123456789" }
const e164 = toE164Mobile("۰۹۱۲۳۴۵۶۷۸۹"); // "+989123456789"
const nationalCode = validateNationalCode("۰۰۸۴۵۷۵۹۴۸");
const postalCode = normalizePostalCode("۱۲۳۴۵۶۷۸۹۰");
const landline = normalizeIranLandline("+98 (21) 8888-8888"); // "02188888888"
```

A landline can have spaces, hyphens, dots and round brackets, and the prefix `0`, `+98`, `0098` or a bare `98`. The area code is required.

### Bank cards and Sheba

```ts
import { detectBankByCard, validateCardNumber, validateSheba } from "@nexload-sdk/persian/bank";

const card = validateCardNumber("۶۰۳۷۹۹۷۵۱۲۳۴۵۶۷۸");
const bank = detectBankByCard("۶۰۳۷۹۹۷۵۱۲۳۴۵۶۷۸");
const sheba = validateSheba("IR820540102680020817909002");
```

Sheba check digits must be 02–98. Bank detection is best-effort researched data; `detectBankByCard` and `detectBankBySheba` return `null` for unknown or unresolved identifiers.

Merged and dissolved banks keep their original `BankId` because legacy cards and Sheba numbers remain in circulation; `getBank(id).mergedInto` identifies the successor (for example `ghavamin` -> `sepah`, `ayandeh` -> `melli`). Blu shares Saman BIN `621986` and is detected from digits 7–8 (`18`/`19`).

### Money (IRR and IRT)

```ts
import { convertMoney, formatMoney, money, parseMoney } from "@nexload-sdk/persian/money";

const price = money(12500, "IRR");
const tomans = convertMoney(price, "IRT"); // { amount: 1250, unit: "IRT" }
const label = formatMoney(price, { displayUnit: "IRT" });
const parsed = parseMoney("۱۲٬۵۰۰", "IRR");
```

Amounts are safe integers with explicit units: 10 IRR = 1 IRT. `parseMoney` reads text by the [rules of `parseNumber`](#digits-and-numbers). `formatMoney` returns `null` for an invalid amount or unit, for an unknown `displayUnit`, and when the amount in `displayUnit` is beyond the safe integers.

### Jalali dates and relative time

```ts
import { formatJalali, jalaliToGregorian, parseJalaliDate } from "@nexload-sdk/persian/date";
import { formatRelativeTime } from "@nexload-sdk/persian/relative";

const date = parseJalaliDate("۱۴۰۳/۰۱/۰۱");
const label = formatJalali(date, { format: "short", timeZone: "Asia/Tehran" });
const gregorian = jalaliToGregorian(1403, 1, 1);

const relative = formatRelativeTime("2024-03-20T12:00:00+03:30", {
  now: "2024-03-20T13:00:00+03:30",
  timeZone: "Asia/Tehran",
});
```

Text is a date only in full ISO form: a four-digit year, a two-digit month and day, and no space around the text, such as `2024-03-20` or `2024-03-20T12:00:00+03:30`. `2024-03`, `2024-3-20` and `2024-03-20` after a space are no dates. `toValidDate`, `formatJalali` and `formatRelativeTime` return `null` for all other text; `toJalali` and the start and end functions throw `RangeError`. For another form, parse the text yourself and pass a `Date`: `parseJalaliDate("1404/07/02")` for Jalali text, `new Date(text)` for a format that you know, such as an HTTP date.

Under 45 seconds returns `همین حالا`. Counts are at least one, so 45–59 seconds displays one minute. At 7 days or more, the label falls back to `formatJalali`.

#### Relative time in Next.js

A relative time depends on the time of the visit. With Cache Components, choose where that time comes from:

- **At request time:** wait for the request, then pass `now`. Render the component inside `<Suspense>`.

  ```tsx
  import { connection } from "next/server";
  import { formatRelativeTime } from "@nexload-sdk/persian/relative";

  export async function PostedAt({ date }: { date: string }) {
    await connection();

    return <time dateTime={date}>{formatRelativeTime(date, { now: new Date() })}</time>;
  }
  ```

- **From a cached value:** read the time in a function with `"use cache"` and pass it as `now`. The label is then as old as the cache entry.
- **In the browser:** set the label in an effect of a Client Component, and render fixed text before that, such as `formatJalali(date)`. The server and the browser then render the same text first.

A Client Component that calls `formatRelativeTime(date)` while it renders needs `<Suspense>` around it, because Next.js prerenders it too. The server can also render it at request time, and the browser reads its own clock again at hydration. If the label changed in between, for example from 5 to 6 minutes, React reports a text mismatch. Pass `now` from the server as a prop, or use the effect.

### Provinces and Zod schemas

```ts
import { findProvince, IRAN_PROVINCES } from "@nexload-sdk/persian/geo";
import { iranMobileSchema, moneySchema } from "@nexload-sdk/persian/zod";

const tehran = findProvince("تهران");
const mobile = iranMobileSchema({ format: "e164" }).safeParse("۰۹۱۲۳۴۵۶۷۸۹");
const price = moneySchema("IRT").safeParse(1250);
```

`findProvince` compares search keys, so `اذربایجان شرقی` finds `آذربایجان شرقی`.

This package imports Zod as a namespace, so that a bundler keeps only the parts in use. If you bundle with esbuild, write `import * as z from "zod"` in your own code too: one `import { z } from "zod"` keeps all of Zod.

### Canonical forms and validation errors

<details>
<summary>Canonical storage formats and Persian error reason mapping</summary>

| Value | Canonical form |
| --- | --- |
| Mobile | `09XXXXXXXXX` |
| E.164 mobile | `+989XXXXXXXXX` |
| National code | 10 ASCII digits |
| Postal code | 10 ASCII digits |
| Legal ID | 11 ASCII digits |
| Landline | 11 ASCII digits, `0[1-8]` followed by 9 digits |
| Card | 16 ASCII digits |
| Sheba | `IR` followed by 24 ASCII digits |

| Validator | Reason | Persian message |
| --- | --- | --- |
| Mobile | `empty` | شماره همراه را وارد کنید. |
| Mobile | `invalid` | شماره همراه معتبر نیست. |
| National code | `empty` | کد ملی را وارد کنید. |
| National code | `invalid_format`, `repeated_digits`, `invalid_checksum` | کد ملی معتبر نیست. |
| Legal ID | `empty` | شناسه ملی را وارد کنید. |
| Legal ID | `invalid_format`, `invalid_checksum` | شناسه ملی معتبر نیست. |
| Postal code | `empty` | کد پستی را وارد کنید. |
| Postal code | `invalid_format`, `repeated_digits` | کد پستی معتبر نیست. |
| Landline | `empty` | شماره تلفن را وارد کنید. |
| Landline | `invalid` | شماره تلفن معتبر نیست. |
| Card | `empty` | شماره کارت را وارد کنید. |
| Card | `invalid_format`, `invalid_checksum` | شماره کارت معتبر نیست. |
| Sheba | `empty` | شماره شبا را وارد کنید. |
| Sheba | `invalid_format`, `invalid_checksum` | شماره شبا معتبر نیست. |

</details>

## API

The root entry `@nexload-sdk/persian` re-exports every module except `./zod`. Each module also has a dedicated subpath:

| Subpath | Key exports | Summary |
| --- | --- | --- |
| `@nexload-sdk/persian` | All non-Zod exports + `Validation`, `InputValue`, `toInputString` | Full core bundle |
| `@nexload-sdk/persian/digits` | `toEnglishDigits`, `toPersianDigits`, `normalizeNumberText`, `parseNumber`, `formatNumber`, `NumberFormatOptions` | Digit conversion, number parsing and formatting |
| `@nexload-sdk/persian/text` | `normalizePersianLetters`, `stripInvisible`, `removeDiacritics`, `normalizePersianText`, `toSearchKey`, `escapeLikePattern`, `toSearchQuery`, `toSearchIndexText`, `slugify` | Text cleanup, search keys/queries, and Unicode slugs |
| `@nexload-sdk/persian/mobile` | `validateIranMobile`, `normalizeIranMobile`, `isValidIranMobile`, `toE164Mobile`, `formatIranMobile`, `MOBILE_ERROR_MESSAGES_FA` | Iranian mobile validation and formatting |
| `@nexload-sdk/persian/identity` | `validateNationalCode`, `normalizeNationalCode`, `isValidNationalCode`, `validateLegalId`, `normalizeLegalId`, `isValidLegalId`, `validatePostalCode`, `normalizePostalCode`, `isValidPostalCode`, `validateIranLandline`, `normalizeIranLandline`, `isValidIranLandline`, error message constants | National code, legal ID, postal code, and landline utilities |
| `@nexload-sdk/persian/bank` | `validateCardNumber`, `normalizeCardNumber`, `isValidCardNumber`, `formatCardNumber`, `detectBankByCard`, `validateSheba`, `normalizeSheba`, `isValidSheba`, `formatSheba`, `detectBankBySheba`, `BANK_IDS`, `IRAN_BANKS`, `getBank`, `CARD_BINS`, `SHEBA_CODES` | Card Luhn, Sheba ISO 7064, and bank detection |
| `@nexload-sdk/persian/money` | `money`, `convertMoney`, `parseMoney`, `formatMoney`, `CURRENCY_LABELS_FA`, `CurrencyUnit`, `Money`, `MoneyRounding`, `MoneyFormatOptions` | Safe-integer IRR/IRT currency math |
| `@nexload-sdk/persian/date` | `TEHRAN_TIME_ZONE`, `JALALI_MONTH_NAMES_FA`, `JALALI_WEEKDAY_NAMES_FA`, `toValidDate`, `toJalali`, `fromJalali`, `formatJalali`, `formatJalaliPattern`, `parseJalaliDate`, `startOfJalaliMonth`, `endOfJalaliMonth`, `startOfJalaliYear`, `endOfJalaliYear`, `isJalaliLeapYear`, `jalaliMonthLength`, `isValidJalaliDate`, `jalaliToGregorian`, `gregorianToJalali` | Deterministic Jalali calendar and date formatting |
| `@nexload-sdk/persian/relative` | `formatRelativeTime` | Persian relative time labels |
| `@nexload-sdk/persian/geo` | `IRAN_PROVINCES`, `PROVINCE_CODES`, `findProvince`, `Province`, `ProvinceCode` | 31 Iranian provinces lookup |
| `@nexload-sdk/persian/zod` | `iranMobileSchema`, `nationalCodeSchema`, `legalIdSchema`, `postalCodeSchema`, `iranLandlineSchema`, `cardNumberSchema`, `shebaSchema`, `jalaliDateSchema`, `moneySchema` | Zod 4 schemas wrapping core validators |

## Configuration

`@nexload-sdk/persian` has no global configuration. Functions accept per-call options:

| Function | Option | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `formatNumber` | `digits` | `"persian" \| "latin"` | `"persian"` | Output digit script |
| `formatNumber` | `grouping` | `boolean` | `true` | Enables thousands separators |
| `formatNumber` | `fractionDigits` | `number` | `undefined` | Fixed decimal places, 0 to 100 |
| `formatNumber` | `minimumIntegerDigits` | `number` | `1` | Shortest integer part, an integer from 1 to 21; zeros fill it from the left, before grouping. `parseNumber` refuses a group after a leading zero, so set `grouping: false` when a number padded beyond three digits is read back |
| `normalizePersianText` | `digits` | `"keep" \| "latin" \| "persian"` | `"keep"` | Controls digit normalization |
| `formatJalali` | `timeZone` | `string` | `"Asia/Tehran"` | IANA zone for wall-time formatting |
| `formatJalali` | `format` | `"short" \| "medium" \| "long" \| "full"` | `"medium"` | Preset format style |
| `convertMoney` | `rounding` | `"error" \| "floor" \| "round" \| "ceil"` | `"error"` | Rounding when converting IRR to IRT |

## Runtime and compatibility

- **Module format:** ESM only, for all 11 entry points. `require()` also loads them on the supported Node versions.
- **Node.js:** `>=22.12.0`.
- **Bun, Edge, and Browser:** Supported; `sideEffects: false` enables tree-shaking.
- **Intl dependency:** Timezone conversion in `./date` and `./relative` requires `Intl` timezone data in the host runtime.
- **Memory:** The package keeps `Intl` formatters for at most 50 time zones and 101 fraction lengths. An unknown time zone is not kept, so many different zone names from requests cannot fill the memory.
- **Clock:** Only `formatRelativeTime` without `now` reads the clock.

## Caveats

> [!WARNING]
> Supported Jalali years are `1–3176`. Calendar conversion APIs (`jalaliToGregorian`, `gregorianToJalali`, `isJalaliLeapYear`, `jalaliMonthLength`) throw `RangeError` outside that range, while formatters and parsers return `null`.

> [!WARNING]
> `parseMoney` rejects decimal strings (including `.0`) and unsafe integers. When `displayUnit` conversion in `formatMoney` is not divisible, `formatMoney` keeps the source unit unless a rounding mode is supplied; `convertMoney` throws `RangeError` without rounding.

> [!WARNING]
> `formatRelativeTime` without `now` reads the clock. In a Next.js application with Cache Components, `next build` stops with an "unstable value" error when a prerendered component does this, also in a Client Component without a `<Suspense>` parent. See [Relative time in Next.js](#relative-time-in-nextjs).

> [!NOTE]
> `parseJalaliDate` accepts `yyyy/mm/dd` or `yyyy-mm-dd` Jalali dates with a four-digit year, plus an optional `time` (`HH:MM`, default `12:00`) in `options.timeZone` (`Asia/Tehran` by default). Outer spaces and invisible marks, such as U+200E and U+200F, do not count.
>
> Gregorian ISO-shaped `DateInput` strings passed to `formatJalali`, `toJalali`, and `formatRelativeTime` follow separate rules: offsetless date-times are wall time in `options.timeZone`, and date-only strings are wall midnight there. Date-times accept `T` or a space and offsets `Z`, `±HH`, `±HHMM`, or `±HH:MM`. Fractional seconds accept 1–9 digits and truncate to milliseconds. Date formatters and parsers return `null` for bad input or an invalid time zone.

## Related packages

- [payload-fields](../payload-fields/README.md) — Payload CMS field factories and Admin UI built on `@nexload-sdk/persian`
- [payload-preset](../payload-preset/README.md) — Uses `TEHRAN_TIME_ZONE` for Payload Admin timezone defaults

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/persian/skills/`:

- `persian` — `skills/persian/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
