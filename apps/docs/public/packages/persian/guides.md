# Guides & Recipes

Persian and Iranian utilities.

**Topic:** guides
**Package:** `@nexload-sdk/persian` v1.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/persian/guides/
## Digits

```ts
import { formatNumber, normalizeNumberText, parseNumber } from "@nexload-sdk/persian/digits";
const amount = parseNumber("۱۲٬۳۴۵"); // 12345
const display = formatNumber(amount); // Persian digits and grouping
const text = normalizeNumberText("۱٬۲۳۴٫۵۰"); // "1234.50"
const minutes = formatNumber(5, { minimumIntegerDigits: 2 }); // "۰۵"
```

`parseNumber`, `normalizeNumberText` and `parseMoney` read the text of one number by the same rules:

* **Digits:** Persian, Arabic-Indic and ASCII. Invisible marks and outer whitespace are ignored.
* **Sign:** none, or one of `-`, `−` (U+2212) and `–` (U+2013) before the digits.
* **Group separators:** `٬`, `,`, `،` or one space character. They can be mixed. The first group has one to three digits and does not start with `0`; each later group has exactly three.
* **Decimal point:** `.` or `٫`, once, with a digit on both sides.

All other text gives `null`: `"125,5"`, `"0,125"`, an unfinished group such as `"125,00"`, and a tab or a line break between digits. `"1,250"` is always 1250.

`parseNumber` returns a `number` and gives `null` beyond the safe integers. `normalizeNumberText` returns ASCII text with every written digit, for a decimal library, a `bigint` or a `numeric` column.

### Parse while somebody types

`125,000` passes through `125,`, `125,0` and `125,00`, which are `null`. Keep the raw text in the input and treat `null` as "not finished": show the error when the field loses focus or the person submits, and block the save while the text gives `null`. Never save the last good value in its place: for `125,5` that is 125, for `125,0000` it is 125000. An empty text gives `null` too, so check for it first when the field is optional.

### Write a number

`formatNumber` accepts finite numbers with absolute value below `1e21`; strings use `parseNumber`. Invalid input throws `RangeError`. A negative Persian number starts with U+200E and `−` (U+2212), so that the sign stays on the left of the digits in right-to-left text; `parseNumber` reads it back. A number that is shown as zero has no sign. `minimumIntegerDigits` (1 to 21) fills with zeros before grouping. `parseNumber` refuses a group after a leading zero, so set `grouping: false` when a number padded beyond three digits is read back. Pass `digits: "latin"` for text that a machine reads.

## Text

```ts
import {
  escapeLikePattern,
  normalizePersianText,
  toSearchIndexText,
  toSearchKey,
  toSearchQuery,
} from "@nexload-sdk/persian/text";
const text = normalizePersianText("كالا ۱۲۳");
const key = toSearchKey(text);
const indexed = toSearchIndexText("نیم‌فاصله", "كالا");
const query = toSearchQuery("كالا ۱۰۰%");
const escaped = escapeLikePattern("100%_test\\");
```

`toSearchIndexText` normalizes inputs, strips diacritics, converts digits to Latin, and appends ZWNJ-joined forms alongside split tokens. `toSearchQuery` builds a deduplicated, LIKE-escaped token string (default `maxTokens: 8`), and `escapeLikePattern` escapes `\`, `%`, and `_` for SQL `LIKE` queries.

Search keys give one form to the spellings that people use for the same word. Do not show a key to a person. `normalizePersianText` and `slugify` keep these letters.

| Letter | In the key | Example |
|---|---|---|
| `أ`, `إ`, `ٱ`, `آ` | `ا` | `آینه` and `اینه` |
| `ؤ` | `و` | `مؤسسه` and `موسسه` |
| `ئ` | `ی` | `پائیز` and `پاییز` |
| `ۀ`, `ة` | `ه` | `خانۀ` and `خانه` |
| `ـ` (kashida) | removed | `سـلام` and `سلام` |

`زكاة` and `زکات` keep different keys, because `ة` becomes `ه`, its usual reading in Persian names.

### Rebuild stored search keys

Version 1 kept the letters of this table in a key. Until a stored key is rebuilt, a query with one of these letters can miss its row.

1. Deploy the new version to every service that writes keys or builds queries, and wait until no old instance runs. Do this before step 2: an old service still searches for `آینه` and does not find the rebuilt key `اینه`.
2. Recompute every stored key in bounded batches that can restart. Do the same for an external search index. For a `searchKeyField` of `@nexload-sdk/payload-fields`, use the SQL statement in the README of that package. Do not save each document again to rebuild its key: in a collection with drafts, an empty update of a published document that has a newer draft writes the draft into the document and unpublishes it.
3. Check that no old key is left: each stored key equals `toSearchIndexText(...)` or `toSearchKey(...)` of its source values.

## Mobile

```ts
import { validateIranMobile, toE164Mobile } from "@nexload-sdk/persian/mobile";
const result = validateIranMobile("۰۹۱۲۳۴۵۶۷۸۹");
const international = toE164Mobile("۰۹۱۲۳۴۵۶۷۸۹"); // +989123456789
```

## Identity

```ts
import { normalizeIranLandline, normalizePostalCode, validateNationalCode } from "@nexload-sdk/persian/identity";
const nationalCode = validateNationalCode("۰۰۸۴۵۷۵۹۴۸");
const postalCode = normalizePostalCode("۱۲۳۴۵۶۷۸۹۰");
const landline = normalizeIranLandline("+98 (21) 8888-8888"); // 02188888888
```

Legal IDs, postal codes and landlines also have `validate`, `normalize` and `isValid` functions. A landline can have spaces, hyphens, dots and round brackets, and the prefix `0`, `+98`, `0098` or a bare `98`. The area code is required.

## Bank

```ts
import { validateCardNumber, detectBankByCard, validateSheba } from "@nexload-sdk/persian/bank";
const card = validateCardNumber("۶۰۳۷۹۹۷۵۱۲۳۴۵۶۷۸");
const bank = detectBankByCard("۶۰۳۷۹۹۷۵۱۲۳۴۵۶۷۸");
const sheba = validateSheba("IR820540102680020817909002");
```

Card and Sheba validation checks format and checksum; Sheba check digits must be 02–98. Bank detection is researched, best-effort data from two independent source reviews (card BINs and Sheba codes); unknown or unresolved identifiers return `null`. Merged and dissolved banks keep their original id because legacy cards and Sheba numbers still exist; `getBank(id).mergedInto` names the successor (for example `ghavamin` → `sepah`, `ayandeh` → `melli`). Blu shares Saman BIN `621986` and is detected from digits 7–8 (`18`/`19`).

## Money

```ts
import { money, convertMoney, formatMoney, parseMoney } from "@nexload-sdk/persian/money";
const price = money(12500, "IRR");
const tomans = convertMoney(price, "IRT"); // 1250 IRT
const label = formatMoney(price, { displayUnit: "IRT" });
const parsed = parseMoney("۱۲٬۵۰۰", "IRR");
```

`formatMoney` returns `null` for an invalid amount or unit, for an unknown `displayUnit`, and when the amount in `displayUnit` is beyond the safe integers. Amounts are safe integers with explicit units: 10 IRR = 1 IRT. `parseMoney` reads text by the rules of [`parseNumber`](#digits) and rejects decimal text, including zero fractional digits, and unsafe integers. When `displayUnit` conversion is not divisible, `formatMoney` keeps the source unit unless rounding is given. `convertMoney` throws for invalid or non-divisible conversion without rounding.

## Date

```ts
import { parseJalaliDate, formatJalali, jalaliToGregorian } from "@nexload-sdk/persian/date";
const date = parseJalaliDate("۱۴۰۳/۰۱/۰۱");
const label = formatJalali(date, { format: "short", timeZone: "Asia/Tehran" });
const gregorian = jalaliToGregorian(1403, 1, 1);
```

`parseJalaliDate` ignores outer spaces and invisible direction marks. Supported Jalali years are 1–3176. Outside that range, calendar conversion APIs throw `RangeError`; formatters and parsers return `null`. Date formatters and parsers return `null` for bad input or an invalid time zone. ISO date-only strings are wall midnight and offsetless ISO date-time strings are wall time in `options.timeZone`, defaulting to `Asia/Tehran`. Date-times accept `T` or a space and offsets `Z`, `±HH`, `±HHMM`, or `±HH:MM`. ISO fractional seconds accept 1–9 digits and truncate to milliseconds, with or without an offset. Text needs a two-digit month and day and no space around it. Other text, also `2024-03`, `2024-3-20` or a date after a space, is no date: `toValidDate` and the formatters return `null`, `toJalali` and the start and end functions throw `RangeError`. For another form, parse the text yourself and pass a `Date`: `parseJalaliDate` for Jalali text, `new Date(text)` for a format that you know. Parsing a Jalali date requires a four-digit year and defaults to noon in that zone. Formatting uses deterministic calendar conversion, not the `Intl` Persian calendar; timezone conversion needs `Intl` timezone data.

## Relative time

```ts
import { formatRelativeTime } from "@nexload-sdk/persian/relative";
const label = formatRelativeTime("2024-03-20T12:00:00+03:30", {
  now: "2024-03-20T13:00:00+03:30",
  timeZone: "Asia/Tehran",
});
```

Counts in relative labels are at least one; 45–59 seconds displays one minute.

Without `now` the function reads the clock. A Next.js application with Cache Components must decide where the time comes from: see [optimization](../optimization/).

## Geography

```ts
import { findProvince, IRAN_PROVINCES } from "@nexload-sdk/persian/geo";
const province = findProvince("تهران");
const provinces = IRAN_PROVINCES;
```

Province data is included; there is no city list. `findProvince` compares search keys, so `اذربایجان شرقی` finds `آذربایجان شرقی`.

## Zod

Install Zod `>=4.6.0 <5.0.0` separately for this optional `./zod` subpath.

```ts
import { iranMobileSchema, moneySchema } from "@nexload-sdk/persian/zod";
const mobile = iranMobileSchema({ format: "e164" }).safeParse("۰۹۱۲۳۴۵۶۷۸۹");
const price = moneySchema("IRT").safeParse(1250);
```

If you bundle with esbuild, write `import * as z from "zod"` in your own code: one `import { z } from "zod"` keeps all of Zod.

## Forms: normalize, store, display

```ts
import { validateIranMobile, formatIranMobile } from "@nexload-sdk/persian/mobile";
const input = "۰۹۱۲۳۴۵۶۷۸۹";
const result = validateIranMobile(input);
if (result.ok) {
  const canonicalForStorage = result.value; // store 09123456789
  const display = formatIranMobile(canonicalForStorage);
}
```

Validate and normalize at input, persist the canonical value, then format on output. On failure use the reason and message tables below.

## Canonical forms

| Value | Canonical form |
|---|---|
| Mobile | `09XXXXXXXXX` |
| E.164 mobile | `+989XXXXXXXXX` |
| National code | 10 ASCII digits |
| Postal code | 10 ASCII digits |
| Legal ID | 11 ASCII digits |
| Landline | 11 ASCII digits, `0[1-8]` followed by 9 digits |
| Card | 16 ASCII digits |
| Sheba | `IR` followed by 24 ASCII digits |

## Validation errors

Validation returns `{ ok: true, value }` or `{ ok: false, reason }`. Message constants map each reason to Persian text.

| Validator | Reason | Persian message |
|---|---|---|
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
