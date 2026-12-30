# Existing dates and the list filter

## Which helper

| Need | Use |
| --- | --- |
| every date of the project, timestamps and dates of other plugins included | `payloadFieldsPlugin({ jalaliDates: true })` |
| the dates of one field list | `withJalaliDates(fields, options)` |
| a new date with bounds or `required` | `jalaliDateField` |

Do not write a walker that sets the component paths of this package by hand. Remove one that exists.

```ts
import { payloadFieldsPlugin } from "@nexload-sdk/payload-fields";

payloadFieldsPlugin({
  jalaliDates: {
    timeZone: "Asia/Tehran",
    display: { digits: "persian" },
    field: ({ name }) => (name === "importedAt" ? false : undefined),
  },
});
```

`field` is called for each date. `false` leaves the field as it is, and `{ pickerAppearance, display }` changes it.

## What it changes

- Field, Cell and Filter of every date in collections, globals and shared blocks. A component that the field sets stays.
- Date text of a client: it is read in `timeZone`, and text that is no date is refused.
- The timestamps `createdAt`, `updatedAt` and `deletedAt` (with `trash`) are declared in Payload's own words and order.

It adds no field, column or index, so it needs no migration. It does need `pnpm payload generate:importmap`.

The appearance is `admin.date.pickerAppearance`, else `dayAndTime` for timestamps and `dayOnly` for the rest. `minDate` and `maxDate` of `admin.date` limit the calendar only.

These do not change: fields of the factories, fields with `timezone`, dates in the blocks of a rich text, and the collections that Payload adds itself (jobs, locks, preferences). A plugin that adds dates must stand before this one (order 900).

## Filter

The filter has the input and the calendar of the field and reads the same Jalali text. It also takes Gregorian text with dashes, which the input of the field refuses: `2025-09-24`, and `2025-09-24 10:00` for `dayAndTime`. For `dayOnly` and `monthOnly` it ignores a time after the day. The operator decides the value:

| Operator | `dayOnly`, `monthOnly` | `dayAndTime` |
| --- | --- | --- |
| `greater_than_equal`, `less_than` | first millisecond of the day (month) | the same, or the exact time |
| `greater_than`, `less_than_equal` | last millisecond of the day (month) | the same, or the exact time |
| `equals`, `not_equals` | `dayOnly`: the whole UTC day, also where Payload's own picker stored it | needs a time |
| `in`, `not_in` | days with a comma between them; only the instants that this package and Payload's picker store | needs a time |
| `exists` | yes or no | yes or no |

- Use a range for timestamps, for dates of an import and for a converted `monthOnly` field: `equals` and `in` can miss a stored time.
- Payload renders a field filter only for top-level fields. A date in a row, tab or group keeps the Gregorian filter, so also both dates of `jalaliDateRangeField`. Set `admin.disableListFilter: true` where that confuses staff.
- `timeOnly` has no filter, because each value holds a day as well.
- An own filter: `overrides.admin.components.Filter`.
