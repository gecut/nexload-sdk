# Production Guides & Recipes

Deep recipes for managed Unicode slugs, Jalali date ranges, integer money fields, Iranian contact & identity, addresses, and schema integration.

**Topic:** guides
**Package:** `@nexload-sdk/payload-fields` v4.3.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-fields/guides/
## Managed Unicode Slugs

The `slugField` factory generates clean, URL-friendly slugs while preserving non-Latin scripts (such as Persian and Arabic):

```ts
import { slugField } from "@nexload-sdk/payload-fields";

const fields = [
  { name: "title", type: "text", required: true },
  ...slugField({
    source: "title",
    overrides: {
      slug: {
        admin: {
          position: "sidebar",
          description: "Built from the title. Use the button to change it.",
        },
      },
    },
  }),
];
```

### Uniqueness & Collision Suffixing

* Slugs are unique by default (`unique: true`). When creating a document whose generated slug already exists, the factory automatically searches for non-colliding suffixes (`-2`, `-3`, up to `-50`).
* **Top-level only:** Uniqueness collision queries apply only to top-level fields. Slugs placed inside nested arrays or groups receive character normalization only.
* If migrating an existing database with duplicate slug values, resolve duplicates before creating unique indexes or pass `unique: false`.

### Slug Locking Mechanism

* When a document is created, `slugLock` defaults to `true`.
* Creating a document always builds the slug from the source field.
* A locked slug follows later source edits unless you pass `regenerateOnSourceChange: false`. Pass a function to decide per document. It gets the document as it was before the save (the latest draft), for example `(storedDocument) => !storedDocument.publishedAt` to keep the slug after the first publication.
* An unlocked slug never follows the source.
* An update that does not send `slugLock` uses the stored one. To set a slug through the API while the stored lock is on, send `slugLock: false` with it; without it the slug stays as it was.

### Slug in the Admin Form

* The slug is plain text (`—` when it is empty) with one button. The button opens the input, and there it builds the slug from the source field, or asks the `generator`. While the source is empty, that button is switched off.
* Typing a slug or building it sets `slugLock` to `false`, so the server keeps the new slug.
* `labels` names the two actions: `{ change: { fa, en }, generate: { fa, en } }`. Each one is optional.
* A read-only field shows the text without a button.
* Class for your admin CSS: `slug-field-component__text`.

***

## Jalali (Persian Solar) Datepicker & Date Ranges

Store standard ISO datetimes while providing a rich Persian Solar calendar widget in Payload Admin:

```ts
import { jalaliDateField, jalaliDateRangeField, withJalaliTimestamps } from "@nexload-sdk/payload-fields";

const fields = [
  jalaliDateField({
    name: "eventDate",
    pickerAppearance: "dayAndTime", // Options: "dayOnly" | "dayAndTime" | "monthOnly" | "timeOnly"
    timeZone: "Asia/Tehran", // Default timezone
    calendarYearsAhead: 1, // The calendar also offers the next Jalali year (default 0)
  }),
  jalaliDateRangeField({
    start: "registrationStart",
    end: "registrationEnd",
  }),
];

// Adds virtual read-only createdAtJalali and updatedAtJalali fields
export const collectionFields = withJalaliTimestamps(fields);
```

### Calendar in the Admin Form

* The calendar opens on a click on the input or with the down arrow key. A chosen day, Escape, or a click or focus outside closes it. Inside a drawer the first Escape closes only the calendar, and the focus stays in the drawer.
* A chosen day gives the focus back to the input. After a double click on a day, the second click does not press what lay under the calendar. After a choice with a finger the focus stays outside the input, so a phone does not open its keyboard again.
* The calendar opens below the input when it fits there in the window, and above it when it fits only there. Above, it must also fit in a scroll box around the field, for example the sidebar of a document. When it fits on neither side, it opens below, where staff can still reach all of it. The page and the input stay where they are, and every month shows six weeks, so the month arrows do not move either. The side is chosen at each opening and stays until the calendar closes. A bar that is fixed to the top of the window counts as free room.
* It ends with the current Jalali year. `calendarYearsAhead` (a non-negative integer, also on `jalaliDateRangeField`) adds later years. A later stored date stays reachable, and staff can always type a later date.
* A read-only field shows the formatted date as plain text, or `—` when it is empty.
* The calendar floats over the content around the input. Where a container cuts it off, set `--jalali-date-calendar-position: static` in your admin CSS. It then always stands below the input and pushes the content down.
* `data-side` on `jalali-date-field__calendar` is `below` or `above`. Use it for space between input and calendar: `margin-block-start` below, `margin-block-end` above.
* Classes for your admin CSS: `jalali-date-field__control`, `jalali-date-field__input`, `jalali-date-field__calendar`, `jalali-date-field__text` and `jalali-date-field__clear`.

### Calendar Package

The Persian calendar comes from `@daypicker/persian` 10 with `react-day-picker` 10. Both are dependencies of this package, so the Admin field needs no extra install. For a Persian calendar in your own component, add both to your project:

```tsx
import { DayPicker } from "@daypicker/persian";
import "react-day-picker/style.css";
```

### Date Storage Guarantees

* The database always stores standard UTC ISO 8601 strings (e.g. `2026-07-24T08:30:00.000Z`).
* For `dayOnly` and `monthOnly`, dates store canonical noon (`12:00:00`) in `timeZone` (default `Asia/Tehran`). This prevents date shifts when users view or edit entries from different browser timezones.
* In `jalaliDateRangeField`, the end field includes server-side validation ensuring that the end date falls on or after the start date.

***

## Safe-Integer Money Fields

Prevent floating point inaccuracies by storing currency in integer minor units:

```ts
import { moneyField } from "@nexload-sdk/payload-fields";

const fields = [
  moneyField({
    name: "unitPrice",
    currency: "IRT", // Stored in Tomans
    minMinorUnits: 0,
    maxMinorUnits: 10_000_000_000,
  }),
  moneyField({
    name: "rialPrice",
    currency: "IRR", // Stored in Rials
    displayCurrency: "IRT", // Displayed as Tomans in Admin UI and list cell
  }),
];
```

### API Strings & Plugin Requirement

* In the Admin UI, users type numbers with Persian or Latin digits and thousands grouping. A text that is no amount, such as `125هزار`, gets a message at the field while somebody types, and the server refuses the save.
* In REST, GraphQL, and Local API calls, values are stored as integers.
* **Critical Requirement:** `payloadFieldsPlugin()` is **REQUIRED** if money values are sent as strings through REST or Local API (e.g. `"۱۲۳٬۴۵۶"` or `"123456"`). Payload's core runs `parseFloat()` on number fields before field hooks run, which corrupts Persian digits. The plugin registers a `beforeOperation` hook that normalizes string values to safe integers before Payload processes them.

### Localized Amounts

Write a localized number or money field one locale at a time. Payload 3.90 and later refuses every `update` with `locale: "all"` in a collection that has such a field. The answer is `This field has an invalid input.`, also when the save does not touch the field and when the document has no amount. A plain Payload `number` field behaves the same. Reading with `locale: "all"` works.

```ts
await payload.update({ collection: "products", id, data: { price: 7 }, locale: "fa" });
await payload.update({ collection: "products", id, data: { price: 8 }, locale: "en" });
```

***

## Iranian Contact & Identity Fields

Standardize phone numbers, national identification, postal codes, and banking fields:

```ts
import {
  bankCardField,
  iranLandlineField,
  iranMobileField,
  legalIdField,
  nationalCodeField,
  postalCodeField,
  shebaField,
} from "@nexload-sdk/payload-fields";

const fields = [
  // Mobile: normalized to national 09XXXXXXXXX or E.164 +989XXXXXXXXX
  iranMobileField({ name: "mobile", storage: "national" }),
  // Landline: normalized with province area code
  iranLandlineField({ name: "phone" }),
  // National Code: 10 digits with checksum validation
  nationalCodeField({ name: "nationalCode" }),
  // Legal Entity ID: 11 digits with checksum validation
  legalIdField({ name: "companyId" }),
  // Postal Code: 10 digits
  postalCodeField({ name: "postalCode" }),
  // Bank Card: 16 digits with Luhn algorithm validation
  bankCardField({ name: "cardNumber" }),
  // Sheba (IBAN): 26 characters (IR...) with ISO 7064 validation
  shebaField({ name: "sheba" }),
];
```

### Validation & Localization

* Values written through any API are normalized server-side in `beforeValidate` (Persian digits converted, dashes/spaces removed).
* Validation errors are localized: admin sessions in `fa` (e.g. `fa-IR`) see Persian error messages; other languages see English error messages.
* Admin list views automatically display formatted strings via `FormattedCell` (e.g. `۰۹۱۲ ۳۴۵ ۶۷۸۹`, `۶۰۳۷-۹۹۱۲-۳۴۵۶-۷۸۹۰`).

***

## Iranian Address Group

Use `iranAddressField` to create a structured address group:

```ts
import { iranAddressField } from "@nexload-sdk/payload-fields";

const fields = [
  iranAddressField({
    name: "shippingAddress",
    required: true,
    recipient: true, // Includes recipientName and recipientMobile fields
  }),
];
```

* Province selection contains all 31 Iranian provinces with localized Persian and English labels.
* Includes city, address line (textarea), and validated postal code.

***

## Search Key Field

Use `searchKeyField` to maintain a hidden, read-only, indexed text field populated with `toSearchIndexText` from one or more source fields on create and update:

```ts
import { searchKeyField } from "@nexload-sdk/payload-fields";

const fields = [
  { name: "title", type: "text", required: true },
  searchKeyField({
    name: "searchKey",
    sources: ["title"],
    localized: true,
  }),
];
```

***

## Schema Adapter (`@nexload-sdk/payload-fields/schema`)

When using `@nexload-sdk/payload-schema` to share validation contracts with frontend forms or RPC endpoints:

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
    ...schemaFields.slug({ source: "title" }),
  },
});
```

> **Note:** `iranAddressField` and `jalaliDateRangeField` are not included in `./schema` in 4.0 because compound fields (groups and rows) require entity-level schema composition.

***

## Troubleshooting & Common Pitfalls

### 1. Custom Admin Controls Fallback to Plain Inputs

If Payload Admin displays plain number or text inputs instead of the Jalali datepicker or formatted money input:

* Regenerate Payload's Import Map by running:
  ```bash
  pnpm payload generate:importmap
  ```
* Ensure `@payloadcms/ui` and `payload` are `>=3.95.0 <4.0.0` and React is `~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`.

### 2. Money Strings Rejected by REST or Local API

If sending string values like `"150000"` or `"۱۵۰٬۰۰۰"` fails validation or gets parsed as `NaN`:

* Ensure `payloadFieldsPlugin()` is registered in your `payload.config.ts` plugins array.
* The plugin interceptively normalizes string money values in `beforeOperation` before Payload's core `parseFloat()` runs.

### 3. Duplicate Slug Migration Errors

If adding `slugField` to an existing collection throws a unique constraint database error:

* Deduplicate existing documents before deploying the schema change, or temporarily configure `slugField({ unique: false })`.
