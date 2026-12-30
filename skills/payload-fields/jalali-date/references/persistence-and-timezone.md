# Persistence and timezone

## Native storage

`jalaliDateField` returns a Payload `date` field. The Admin component saves `Date.toISOString()` and clears with `null`. Do not store Jalali strings, split year/month/day columns, or duplicate timestamps.

## One time zone

`timeZone` (default `Asia/Tehran`) decides everything that the field reads and stores: noon of `dayOnly` and `monthOnly`, the time of `dayAndTime`, date text of a client, `min`, `max`, the input, the calendar and the filter. The zone of the browser and of the server never counts.

`display` changes the text of cells and locked fields: `dateStyle`, `timeStyle` and `digits`. Its `timeZone` follows the field; leave it out.

## Text that a client sends

The `beforeValidate` hook reads it, with `timeZone: "Asia/Tehran"`:

| Mode | Text | Stored |
| --- | --- | --- |
| `dayOnly` | `2025-09-24`, `2025-09-24T23:30`, `1404-07-02`, `1404/7/2`, `۱۴۰۴/۰۷/۰۲` | `2025-09-24T08:30:00.000Z` |
| `monthOnly` | `2025-10-10`, `1404-07-18` | `2025-09-23T08:30:00.000Z`, the first of Mehr |
| `dayAndTime` | `2025-09-24T10:00`, `1404/07/02 10:00` | `2025-09-24T06:30:00.000Z` |
| `dayAndTime` | `2025-09-24`, `1404-07-02` | `2025-09-23T20:30:00.000Z`, the start of the day |
| any | text with `Z` or an offset, a `Date` | not changed, also not to noon |
| any | an empty text | `null` |
| any | `2025/09/24`, `1404-13-01`, `1404/07/02 25:00`, `soon` | refused with `date.invalid` |

- Jalali years are 1200 to 1599. Outside them dashes are Gregorian and slashes are refused.
- `1404-07-02 10:00` and `1404-07-02T10:00` have the form of an ISO date-time: Gregorian year 1404. Use slashes.
- The Admin input reads Jalali text only, with slashes or dashes. A Gregorian date is unreadable there.

## Bounds

`min` and `max` take the same text. Without a time, `min` starts with the first and `max` ends with the last millisecond of the day, or of the month for `monthOnly`. `dayAndTime` with a time, and any text with `Z` or an offset, is one exact instant. `dayOnly` and `monthOnly` ignore a time without an offset. The factory throws `Invalid Jalali date bounds.` for unreadable text, for `1404-07-02 10:00`, and when `min` is after `max`.

The calendar disables the days outside the bounds. A bound within a day still allows a wrong time on that day; the save names it.

## Formatting

`formatJalaliDate(value, options)` accepts Date/string/number, returns null for null/undefined/invalid values, and supports short/medium/long/full date style, short/medium time style, Persian/Latin digits, and IANA timezone.

An invalid IANA timezone throws; only invalid date values normalize to null. Validate configured timezone during startup/build.

## Migration

From version 4 to 5:

- A bound without a time allows its whole day now, in every appearance, and with `monthOnly` its whole month. Check each `min` and `max`.
- A `max` of `dayOnly` that was set one day later, because the last day was refused, now allows one day too many. Remove that day.
- A `max` of `dayAndTime` such as `2025-09-25` ended at 00:00 of that day. Write the time to keep that end: `2025-09-25T00:00`.
- Write Gregorian bounds with dashes: `2025/09/24` throws now.
- A client that sent `1404-07-02` stored the Gregorian year 1404. Look for stored dates in the Gregorian years 1200 to 1599 and correct them.
- A client that sends text without an offset gets the time zone of the field, not of the server.

Moving from stored Jalali strings to ISO dates requires an explicit timezone-aware data migration. Formatting-only changes require no persistence migration. Adding a new nullable field can still require a schema migration in the consuming Payload app; inspect its database adapter and migration workflow before claiming otherwise. Never infer historical timezone silently.
