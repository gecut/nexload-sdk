---
name: payload-fields-jalali-date
description: "Use when adding, migrating, debugging or reviewing @nexload-sdk/payload-fields Jalali dates: ISO storage at noon in timeZone, picker modes, min/max bounds, date text from an API, null and clear behavior, the Jalali list filter, jalaliDates/withJalaliDates for existing dates and timestamps, virtual timestamps, Admin UI, or date tests."
metadata:
  package: "@nexload-sdk/payload-fields"
  audience: consumer
---

# Payload Jalali Date Fields

## Purpose

Preserve native Payload date storage while providing explicit, tested Jalali presentation and picker behavior across timezone and mode boundaries.

## Trigger boundary

- Use for `jalaliDateField`, `withJalaliDates`, the `jalaliDates` option of `payloadFieldsPlugin`, the list filter, `formatJalaliDate`, picker modes, time zones, bounds, nulls, Admin date UI, and `withJalaliTimestamps`.
- Do not use for generic Import Map architecture, money, slugs, or non-Payload date arithmetic.
- Compose with `payload-fields-core` only when exports, protected overrides, or consuming Import Map setup also change.

## Source of truth

Use date factory/formatter source, Admin field/cell/helper source, package tests, README, and actual browser behavior. Treat docs claims unsupported by component tests as caveats, not guarantees.

## Required inspection

Read `src/date/index.ts`, `date-text.ts`, `jalali-dates.ts`, `stored-instant.ts`, picker types, Admin date field, filter and cell, both package test files, package exports, and the consuming Payload timezone/configuration.

## Decision flow

1. Keep storage as a native Payload ISO date and choose `timeZone`. A new date uses `jalaliDateField`; dates that exist already, timestamps and dates of other plugins use `payloadFieldsPlugin({ jalaliDates: true })`.
2. Choose one of four picker appearances from required user behavior.
3. Define canonicalization, null/clear, and time-edit behavior explicitly.
4. Prefer `jalaliDates` to `withJalaliTimestamps`: it shows and filters the real timestamps. Use virtual timestamps only for derived read-only text.
5. Add pure date tests and Admin component/browser coverage for the selected mode.

## Implementation workflow

1. Write a failing test for the exact Jalali date and local-time result.
2. Put calendar arithmetic in a pure helper on `@nexload-sdk/persian/date`; avoid native Gregorian `setDate(1)` for month-only.
3. Persist through `toISOString()` and clear with `null`.
4. Run `pnpm payload generate:importmap`, or Payload shows its own Gregorian filter.
5. Run date tests in a second process time zone, such as `TZ=America/New_York`.
6. Verify Admin accessibility, read-only, invalid input, and external value updates.

## Invariants

- Jalali is input/presentation only; persistence is a normal ISO date value.
- `dayOnly` stores 12:00:00.000 of the day in `timeZone` (default `Asia/Tehran`), never in the zone of the browser or the server.
- `monthOnly` stores noon of the first day of the Jalali month in `timeZone`.
- Date text without an offset belongs to `timeZone`. Dashes without a time and slashes are Jalali in the years 1200 to 1599. A Gregorian date needs dashes; slashes outside these years are refused.
- `min` and `max` without a time allow the whole day, or the whole month for `monthOnly`. The calendar offers no day outside them.
- `dayAndTime` and `timeOnly` retain date/time context only to the extent tested; do not overclaim current UI behavior.
- `timeZone` decides what is stored. `display` changes the text of cells and locked fields only; do not give it another `timeZone`.
- Only the clear button or an empty input persists `null`; a second click on the chosen day keeps the date.
- `calendarYearsAhead` limits the calendar only, never typed or stored dates.
- Invalid formatter input returns `null`.
- Virtual timestamps are read-only, non-persisted derived text fields.

## Security and edge cases

Never read the day from the first ten characters of the ISO text: noon in a zone far to the east lies in another UTC day. Invalid IANA timezones throw. `"1404-07-02 10:00"` has the form of an ISO date-time, so it is a day of the Gregorian year 1404; write a Jalali date with a time with slashes. An unreadable text is sent as `UNREADABLE_ENTRY`. The `beforeValidate` hook refuses every value that is no date, because Payload skips validation for drafts and for fields whose condition fails, and one stored unreadable date makes the whole collection unreadable. Never turn that refusal into a returned value. The list filter works for top-level fields only, because Payload renders it only there.

## Verification

Run package build/lint/test. Cover 1403-02-15 to 1403-02-01, Nowruz/leap boundaries, noon in the zone of the field, date text and bounds in two process time zones, filter operators, ISO/null persistence, four modes, timezone formatting, invalid values, clear/read-only flows, virtual timestamp defaults/opt-outs/collisions/hook order, and Admin accessibility.

## Reference routing

- Read [persistence and timezone](references/persistence-and-timezone.md) before choosing storage, bounds, or the text that a client sends.
- Read [existing dates and filter](references/existing-dates-and-filter.md) for `jalaliDates`, `withJalaliDates`, timestamps and list filters.
- Read [picker modes](references/picker-modes.md) for current mode contracts and caveats.
- Read [UI test matrix](references/ui-test-matrix.md) before claiming Admin behavior complete.

## Handoff requirements

State storage format, `timeZone`, bounds, fields converted by `jalaliDates`, Import Map run, mode, canonicalization, null behavior, virtual fields, known UI caveats, exact pure/component/browser tests, and any data migration impact.
