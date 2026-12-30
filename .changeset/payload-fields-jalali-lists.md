---
"@nexload-sdk/payload-fields": minor
---

Add a Jalali list filter and Jalali dates for existing fields.

- `payloadFieldsPlugin({ jalaliDates: true })` gives every date of the config the Jalali input, cell and list filter: collections with their timestamps, globals, shared blocks and the dates of earlier plugins. It adds no field, column or index. `{ timeZone, display, field }` changes it, and `field` can leave a date out.
- `withJalaliDates(fields, options)` does the same for one list of fields.
- `jalaliDateField` has a list filter, `@nexload-sdk/payload-fields/admin/jalali-date-filter`. Remove `disableListFilter` where you set it because of the Gregorian filter. Payload shows it only for top-level fields.
- `searchKeyField({ index: false })` leaves out the B-tree index. On PostgreSQL the save of a key over some 1,300 Persian characters can fail with it.

Run `pnpm payload generate:importmap` after the update. Until then Payload shows its own filter.
