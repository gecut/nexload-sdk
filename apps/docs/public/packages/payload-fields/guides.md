# Production Guides & Recipes

Deep recipes for managed Unicode slugs, Jalali date ranges, integer money fields, Iranian contact & identity, addresses, and schema integration.

**Topic:** guides
**Package:** `@nexload-sdk/payload-fields` v5.0.0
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

* Slugs are unique by default (`unique: true`). When another document has the slug, also one in the trash, the new one gets the first free number from `-2` to `-50`, and after that a random suffix such as `-3f9c1a7e`. One query finds it. An `afterRead` hook that changes the slug hides the taken numbers, so any taken slug then gets the random suffix.
* An update that keeps its slug runs no query. A save that publishes a draft looks again, because another document may have taken the slug since. A save of a draft through the Local API, a hook or GraphQL looks as well.
* The saves of one transaction never choose the same slug. So a bulk update can publish drafts with one title together: they get `news`, `news-2` and `news-3`.
* A localized slug is unique in each locale. A save that writes a draft into the document writes the slugs of all locales, so it looks for a free one in the others too, with one query for each. A publication in Persian can therefore add a number to the English slug.
* A duplicate builds its slugs from the titles and gets the next free number in each locale. A slug in a group or a row gets a random suffix. `overrides.slug.hooks.beforeDuplicate` replaces that.
* A write with `locale: "all"` treats each locale like a save of its own. One slug for a localized title comes from the default locale, or else from the first locale that gives one. That needs a localized field, not a [localized container](#localized-containers).
* **Two requests at the same moment** can choose the same slug. The unique index then refuses one of them with a `ValidationError` at the slug. Run that save again.
* **Top-level only:** Uniqueness collision queries apply only to top-level fields. Slugs placed inside nested arrays or groups receive character normalization only.
* If migrating an existing database with duplicate slug values, resolve duplicates before creating unique indexes or pass `unique: false`.

### No Slug

A slug is never `""`. A title without a letter or a digit, such as `"!!!"`, keeps the stored slug on an update and gives `null` on a create. A cleared slug is `null`. An old row keeps its `""` until its next save, so ask for both:

```ts
const withoutSlug = { or: [{ slug: { equals: null } }, { slug: { equals: "" } }] };
```

The tests run on SQLite and PostgreSQL, where a unique index accepts many `null`. MongoDB can count `null` as a value, so test two documents without a slug there, or make the slug required.

### Slug Locking Mechanism

* When a document is created, `slugLock` defaults to `true`.
* A document without a slug builds one from the source field: a new document, a draft that saved itself before it had a title, and a locale whose title comes later.
* A locked slug follows later source edits unless you pass `regenerateOnSourceChange: false`. Pass a function to decide per document. It gets the document as it was before the save (the latest draft), for example `(storedDocument) => !storedDocument.publishedAt` to keep the slug after the first publication. With `drafts.autosave` use a function, not `false`: an autosave can send half a title, and with `false` the slug of that first title stays.
* An unlocked slug never follows the source.
* An update that does not send `slugLock` uses the stored one. To set a slug through the API while the stored lock is on, send `slugLock: false` with it; without it the slug stays as it was.

### Slug in the Admin Form

* The slug is plain text (`—` when it is empty) with one button. The button opens the input, and there it builds the slug from the source field, or asks the `generator`. While the source is empty, that button is switched off.
* Typing a slug or building it sets `slugLock` to `false`, so the server keeps the new slug.
* `labels` names the two actions: `{ change: { fa, en }, generate: { fa, en } }`. Each one is optional.
* A `generator` that fails, or gives a text without a letter or a digit, shows a message below the button until the next try or edit.
* A read-only field shows the text without a button.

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
* The calendar offers no day outside `min` and `max`. With `monthOnly` it offers whole months. A time can still lie outside a bound within its day; the save names that.
* The input keeps the cursor while somebody types. It reads Jalali text only: `1404/07/02` or `1404-7-2` in any digits, with a time for `dayAndTime`. A Gregorian date such as `2025-09-24` is unreadable there. The message about it comes after the press or the key that leaves the field.
* `overrides.admin.placeholder` replaces the example that an empty input shows.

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

### Text of a Date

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

* A Gregorian date needs dashes. Slashes are Jalali, in the years 1200 to 1599 only.
* A Jalali date with a time needs slashes. `"1404-07-02 10:00"` has the form of an ISO date-time, so it is a day of the Gregorian year 1404.

`min` and `max` take the same text. Without a time they allow the whole day, also with `dayAndTime`, and with `monthOnly` the whole month. With `dayAndTime` a time makes an exact end; `dayOnly` and `monthOnly` ignore it. With `Z` or an offset a bound is one exact instant. The factory throws `Invalid Jalali date bounds.` for text that is no date, for `"1404-07-02 10:00"`, and when `min` is after `max`.

```ts
jalaliDateField({ name: "day", min: "1404/01/01", max: "1404/12/29" }); // both days are allowed
jalaliDateField({ name: "opensAt", pickerAppearance: "dayAndTime", min: "2025-09-24T10:00" });
```

### Jalali Dates Everywhere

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

* The appearance comes from `admin.date.pickerAppearance`. Without one it is `dayOnly`, and `dayAndTime` for the timestamps.
* These stay as they are: a component that the field sets itself, a field of a factory of this package, a field with `timezone`, a date in a block of a rich text, and the collections that Payload adds itself, for example its jobs.
* Date text that a client sends to such a field is read as in [Text of a Date](#text-of-a-date). Before, Payload stored it in the time zone of the server.
* `minDate` and `maxDate` of `admin.date` limit the calendar. They do not stop a save, as in Payload.

### Jalali List Filter

`jalaliDateField` (except `timeOnly`) and the converted dates have a list filter with the input and calendar of the field. Run `pnpm payload generate:importmap` after the update: until then Payload cannot find the component and shows its own filter.

* The filter reads the Jalali text that the field reads. It also takes Gregorian text with dashes, which the input of the field refuses: `2025-09-24`, and `2025-09-24 10:00` for `dayAndTime`. For `dayOnly` and `monthOnly` it ignores a time after the day.
* A day stands for its right edge: "greater than or equal" and "less than" use its first millisecond, "greater than" and "less than or equal" its last one, in the time zone of the field.
* For `dayAndTime`, "equals" and "in" need a time as well. Use a range for `createdAt` and other timestamps.
* "Equals" on a `dayOnly` field finds the whole UTC day, so also a date that Payload's own picker stored. "In" takes days with a comma between them. It finds the instants that this package and Payload's picker store, and no other time of that day.
* Use a range also for a converted `monthOnly` field and for dates from an import.
* Payload shows a field filter only for top-level fields. A date in a row, tab or group, and so both dates of `jalaliDateRangeField`, keeps Payload's Gregorian filter. `admin.disableListFilter: true` removes it.
* `overrides.admin.components.Filter` replaces the filter of the factory.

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

### Plugin Requirement

**Critical Requirement:** `payloadFieldsPlugin()` is **REQUIRED** when an amount can arrive as text through REST or the Local API. Payload runs `parseFloat()` on number fields before the hooks of a field, so `"125,000"` would be stored as `125`. The plugin reads the text first, in its `beforeOperation` hook. Numbers work without it.

### Text of an Amount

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

* Without the plugin Payload cuts the text before any hook of the field runs: `"125,000"` is stored as `125`.
* Payload skips the validation of a draft (unless `versions.drafts.validate` is `true`), so a draft can hold the fraction `1250.5`. The other refusals work in a draft too.
* Send `blockType` with each row of a `blocks` field. A row without it is read only where every block that has the name uses it as an amount. Elsewhere Payload can still cut the text.
* The plugin does not read money in the blocks of a rich text. Send numbers there.
* `parseMoneyToMinorUnits(text, currency)` reads text by the same rules. It throws a `TypeError` for text that is no amount and a `RangeError` for too many decimals or an unsafe number. Its text holds major units: `"12.5"` in a currency with two decimals is `1250`.

In your own input, `null` from `parseNumber` or a thrown error can mean "not finished yet". Keep the text, show the error when the focus leaves the input, and block the save until the text can be read. The Admin fields do the same: the message comes after the press or the key that leaves the field, or at once for a character that no amount or date has. The form holds `UNREADABLE_ENTRY` until then.

`digits: "latin"` in `display` gives Latin digits. A `locale` that you set brings its own digits and wins. In the Admin input a locale whose numbers cannot be read back, such as `de-DE`, falls back to the digits of `digits`.

An `IRR` field with `displayCurrency: "IRT"` shows and reads one decimal in the input, so `12,345` rials are `1,234.5` toman. The list cell rounds.

### Amounts in the Admin Form

* The input keeps the cursor while somebody types, and groups the digits when the focus leaves it. A pasted `125,5` is unreadable; it is not read as `1255`. Only the separators that the field wrote itself move with the digits: `000` in `125,000` replaced by a typed `5` gives `1,255`.
* An amount that the config or the permissions lock is plain text.
* While the text is unreadable the form holds `UNREADABLE_ENTRY`, so the server refuses the save and names the field.

### Money List Filter

The list filter reads an amount like the input of the field, in the currency that the list shows: `1250` finds 12,500 stored rials with `displayCurrency: "IRT"`, and `12.50` finds 1250 cents. The empty input names the currency. Run `pnpm payload generate:importmap` after the update: until then Payload shows its own filter, which compares the text with the stored minor units.

* "In" takes amounts with a comma and a space, or a semicolon, between them: `1,250, 2,000`.
* An amount that the field cannot store, such as `12505` rials in a toman field, is unreadable. The message comes after the press or the key that leaves the input.
* The list cell rounds, and the filter does not: `1,234` toman does not find 12,345 rials.
* Payload shows a field filter only for top-level fields. An amount in any container keeps Payload's filter, which takes minor units of the stored currency: a group, a tab, a `row` or a `collapsible`, with or without a name. `admin.disableListFilter: true` removes it.
* `overrides.admin.components.Filter` replaces the filter of the factory.

### Localized Amounts

Write a localized number or money field one locale at a time. Payload 3.90 and later refuses every `update` with `locale: "all"` in a collection that has such a field. The answer is `This field has an invalid input.`, also when the save does not touch the field and when the document has no amount. A plain Payload `number` field behaves the same. Reading with `locale: "all"` works.

```ts
await payload.update({ collection: "products", id, data: { price: 7 }, locale: "fa" });
await payload.update({ collection: "products", id, data: { price: 8 }, locale: "en" });
```

***

## Admin CSS

`admin.className`, `admin.style` and `admin.width` in `overrides` reach the outer element of the slug, date, money and Iranian text fields, and `admin.placeholder` reaches the input. All components follow the direction of the panel, right to left and left to right.

| Part | Classes |
| --- | --- |
| Amount | `money-field`, `money-field__text` (locked by config or permission), `money-field__currency`, `money-field__error` |
| Date | `jalali-date-field`, `jalali-date-field__control` (box around input and calendar), `jalali-date-field__input`, `jalali-date-field__calendar`, `jalali-date-field__text` (locked), `jalali-date-field__clear`, `jalali-date-field__error` |
| Date filter | `jalali-date-filter`, `jalali-date-filter__error` |
| Amount filter | `money-filter`, `money-filter__error` |
| Slug | `slug-field-component`, `slug-field-component__control` (text or input with the button), `slug-field-component__text`, `slug-field-component__error` |

* The input of an amount and the currency stay direct children of `.money-field`, and the messages direct children of their field. A message stands between the label and the input.
* A locked Iranian text field stays an input, which is disabled. A locked amount, date and slug are text. While the form loads or saves, the input of an amount or a date stays and is read-only.
* The calendar style lies in the cascade layer `payload-default`, next to Payload's own. Any style of yours without a layer, or in a later layer, wins.
* The calendar floats. Set `--jalali-date-calendar-position: static` where a container cuts it off, and it always stands below the input. `data-side` on the calendar is `below` or `above`:

```css
.jalali-date-field__calendar[data-side="below"] { margin-block-start: 8px; }
.jalali-date-field__calendar[data-side="above"] { margin-block-end: 8px; }
```

A cell in the first column of a list follows Payload: on the page it opens the document, in a drawer it chooses the row.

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

### Copies of a Unique Number

A duplicate leaves a unique field of these factories empty, because no two documents may hold one number. A required one refuses the copy with "This field is required.": send a new value in the `data` of the duplicate, or set `disableDuplicate: true` on the collection. `overrides.hooks.beforeDuplicate` replaces that. `ltrTextField` keeps the rule of Payload, which adds " - Copy" to a unique text.

### Validation & Localization

* Values written through any API are normalized server-side in `beforeValidate` (Persian digits converted, dashes/spaces removed). With `locale: "all"` a localized field is normalized in each locale, but not a field in a [localized container](#localized-containers).
* Validation errors are localized: admin sessions in `fa` (e.g. `fa-IR`) see Persian error messages; other languages see English error messages.
* Admin list views automatically display formatted strings via `FormattedCell` (e.g. `۰۹۱۲ ۳۴۵ ۶۷۸۹`, `۶۰۳۷-۹۹۱۲-۳۴۵۶-۷۸۹۰`).

### Localized Containers

`locale: "all"` works with a localized field, also in a plain group or in rows. It does not work with a localized container such as `{ type: "group", localized: true, fields: [...] }` or a localized tab with a name: Payload then does not run the hooks of the inner fields for each locale. The values are stored as they came, without an error. A mobile keeps the text of the client, and a slug or a search key stays `null`. Write one locale at a time, or localize the fields instead of the container:

```ts
await payload.update({ collection: "branches", id, data: { contact: { mobile: "+98 912 345 6789" } }, locale: "fa" });
await payload.update({ collection: "branches", id, data: { contact: { mobile: "+98 912 345 6780" } }, locale: "en" });
```

Payload 3.97 refuses a localized array or localized blocks in such a write with `This field has an invalid input.`.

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

Use `searchKeyField` to maintain a hidden, read-only text field, indexed by default, populated with `toSearchIndexText` from one or more source fields on create and update:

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

Query it with `toSearchQuery` of `@nexload-sdk/persian/text` and `like`.

### Index on PostgreSQL

`index: true`, the default, creates a B-tree index. It has two limits:

* It does not speed up `like`, which is `ILIKE '%word%'`.
* One row of it holds 2,704 bytes, some 1,300 Persian characters. The save of a longer key can fail.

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

### Backfill workflow (expand, migrate, verify)

1. **Expand:** Deploy the collection with `searchKeyField(...)` and run migrations so new writes populate `searchKey`.

2. **Migrate:** Save existing rows in bounded, restartable batches, once for each locale when the key is `localized`, so the hook computes each key:

   ```ts
   await payload.update({ collection: "products", id, data: {}, locale, depth: 0 });
   ```

3. **Verify:** Check that no active rows have a missing or stale `searchKey`, then switch search reads to query `searchKey`.

> **Drafts:** In a collection with drafts, such an update writes the newest version into the document. A published document that has a newer draft would lose its publication. Read each document with `draft: true` first and skip it when its `_status` is `draft`: its next publication writes the key.

### Rebuild stored keys after an update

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

`minLength` and `maxLength` of `schemaFields.ltrText` count UTF-16 units, as Payload does: an emoji counts two. The schema takes them from `overrides` too.

In a file that the browser loads, write `import * as z from "zod"`. One `import { z } from "zod"` brings all of Zod into the bundle.

> **Note:** `iranAddressField` and `jalaliDateRangeField` are not included in `./schema` because compound fields (groups and rows) require entity-level schema composition.

***

## Migration to 5.0

Update `payload-fields` 5, `payload-schema` 4 and `persian` together, on Payload 3.95 or later. Then regenerate the Import Map for the new list filters of dates and amounts:

```bash
pnpm payload generate:importmap
```

### Amounts

| | Before | After |
|---|---|---|
| `create({ data: { price: "125,000 تومان" } })` with the plugin | `125` stored | refused at `price` |
| `"125,5"` with the plugin | `1255` stored | refused at `price` |
| `"1,250.50"` for an integer amount | `1` stored | refused; a draft without validation keeps `1250.5` |
| `"125,000"` in a group without a name | `125` stored | `125000` |
| `parseMoneyToMinorUnits("125,5", "IRT")` | `1255` | throws a `TypeError` |
| `moneyField({ display: { digits: "latin" } })` | Persian digits | Latin digits |

Send the number, and leave the label to the page:

```ts
await payload.create({ collection: "products", data: { price: "125,000 تومان" } }); // before
await payload.create({ collection: "products", data: { price: 125000 } }); // after
```

Pass the raw text of a person to the parser. Do not strip separators first: that brings the wrong amounts back.

```ts
const price = parseMoneyToMinorUnits(text.replaceAll(",", ""), "IRT"); // before
const price = parseMoneyToMinorUnits(text, "IRT"); // after
```

Look for wrong amounts that an older version stored: an amount under 1,000 in a table of large prices can be a cut text.

### Dates

| | Before | After |
|---|---|---|
| `"1404-07-02"` | a Gregorian date in the year 1404 | 2 Mehr 1404 |
| `"2025/09/24"` | a Jalali date in the year 2025 | refused, also in the Admin input |
| `"2025-09-24T10:00"` | in the time zone of the server | in the time zone of the field |
| `"2025-09-24"` with `dayOnly` | midnight in UTC | noon in the time zone of the field, on the same day |
| `"2025-09-24"` with `dayAndTime` | midnight in UTC | midnight in the time zone of the field |
| `max: "2025-09-24"` with `dayOnly` | refuses that day | allows that day |
| `max: "2025-09-24"` with `dayAndTime` or `timeOnly` | refuses everything after 00:00 of that day | allows the whole day |
| `min: "2025-09-24"` with `monthOnly` | refuses Mehr, which began on 23 September | allows Mehr |
| `max: "2025-09-24T10:00"` with `dayOnly` | refuses that day, which is stored as noon | ignores the time and allows that day |
| `max: "1404/07/02"` or `"1404-07-02"` | a Gregorian bound that refuses every date of today | a Jalali bound |
| `max: "2025/09/24"` or `"1404-07-02 10:00"` | a Gregorian bound | throws when the module loads |

```ts
jalaliDateField({ name: "day", max: "2025-09-25" }); // before: the last allowed day was 24 September
jalaliDateField({ name: "day", max: "2025-09-24" }); // after
```

A `max` without a time that you meant as an exact end needs the time now:

```ts
jalaliDateField({ name: "deadline", pickerAppearance: "dayAndTime", max: "2025-09-25" }); // before: the end was 00:00 of 25 September
jalaliDateField({ name: "deadline", pickerAppearance: "dayAndTime", max: "2025-09-25T00:00" }); // after, for the same end
```

A client that sends an instant with `Z` or an offset needs no change.

### Slugs

| | Before | After |
|---|---|---|
| A title without letters, or a cleared slug | `""` stored, and a second such document refused | `null` |
| A title that loses its letters on an update | `""` stored | the stored slug stays |
| More than 50 equal slugs | the save fails | a random suffix |
| A slug of a document in the trash | the save fails | the next number |
| Autosaved drafts with one title, published together | all stay drafts | each gets its number |
| A publication whose slug in another locale is taken | refused | that locale gets the next number |
| A duplicate with a localized slug | `Novel - Copy` in the other locales | `Novel-2` |
| A write with `locale: "all"` and a localized slug | no slug, or the text as it was typed | a slug for each locale |
| `regenerateOnSourceChange: false`, with a title after the first save | no slug | a slug from the first title |
| A `generator` that gives no slug | an empty slug | `500`, and a message in the Admin |

Search for `null` and `""` while old rows exist, see [No Slug](#no-slug).

### Copies of a Document

A duplicate leaves a unique mobile, landline, national code, legal ID, postal code, card or Sheba empty. Before, it was refused or stored `09123456789 - Copy` in a draft. When the field is required, send a new value with the duplicate, see [Copies of a Unique Number](#copies-of-a-unique-number).

### Search Keys

`@nexload-sdk/persian` builds other keys now. [Rebuild the stored ones](#rebuild-stored-keys-after-an-update) after every service runs the new version.

### Admin Panel

| | Before | After |
|---|---|---|
| Locked amount | a read-only `input` | `span.money-field__text` |
| Message about an unreadable amount or date | below the input, with each key | above the input, after the focus left the field |
| Date input | `dir="ltr"` | the direction of the panel |
| Calendar style | outside a layer | in `@layer payload-default` |
| Clear button while the form loads or saves | gone | disabled |
| `className`, `width`, `style`, `placeholder` of `admin` | ignored | used |
| `IRR` shown in toman | the last digit in rials is hidden | one decimal |

Remove the rules of your panel that worked around these:

```css
/* before */
.money-field:has(> input:read-only) { --box: transparent; }
.jalali-date-field__input { direction: rtl; }
.jalali-date-field > p[role="alert"] { order: -1; }

/* after */
.money-field:has(> .money-field__text) { --box: transparent; }
```

A rule for `.money-field > input + span` does not match a locked amount. Use `.money-field__currency`.

### Schema

The length of `schemaFields.ltrText` counts UTF-16 units. Raise `maxLength` where people write emoji up to the limit.

***

## Troubleshooting & Common Pitfalls

### 1. Custom Admin Controls Fallback to Plain Inputs

If Payload Admin displays plain number or text inputs instead of the Jalali datepicker or formatted money input, or a Gregorian list filter:

* Regenerate Payload's Import Map by running:
  ```bash
  pnpm payload generate:importmap
  ```
* Ensure `@payloadcms/ui` and `payload` are `>=3.95.0 <4.0.0` and React is `~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`.

### 2. Money Text Refused or Cut

* `"125,000"` is stored as `125`: `payloadFieldsPlugin()` is not in `plugins`, or the amount stands in a block of a rich text. Add the plugin, or send a number.
* `"125,000 تومان"` or `"125,5"` is refused: the text is not exactly one amount. See [Text of an Amount](#text-of-an-amount).
* An amount in a `blocks` field is cut although the plugin runs: send `blockType` with the row.

### 3. Duplicate Slug Migration Errors

If adding `slugField` to an existing collection throws a unique constraint database error:

* Deduplicate existing documents before deploying the schema change, or temporarily configure `slugField({ unique: false })`.
