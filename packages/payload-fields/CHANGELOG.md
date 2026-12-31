# @nexload-sdk/payload-fields

## 5.0.0

### Major Changes

- 0c0011f: Move to the current platform: Payload 3.95, Next.js 16.4.5, Zod 4.6 and current Node.js patches. This 0.x minor contains breaking changes for `payment`, `seal` and `sms`.

  Update the Node.js image first. Then update Payload, Next.js, React and Zod together with these packages.

  | Range                                | Before                                                                         | After                                             |
  | ------------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------- |
  | `payload`, `@payloadcms/*`           | `>=3.85.0 <4.0.0`; `payload-editor` `>=3.68.5 <4`; `healthcheck-payload` `>=3` | `>=3.95.0 <4.0.0`                                 |
  | `react`, `react-dom`                 | `^19.0.1 \|\| ^19.1.2 \|\| ^19.2.1`                                            | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
  | `next` (`seo`, `payload-revalidate`) | `>=16.0.0 <17`                                                                 | `>=16.4.5 <17.0.0`                                |
  | `zod`                                | `>=4.1.0 <5.0.0`; `payment`, `seal`, `sms` `>=4.2.0 <5.0.0`                    | `>=4.6.0 <5.0.0`                                  |
  | Node.js                              | `>=20.9.0`, or not stated                                                      | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1`           |

  Each package has only the ranges of the peers that it uses. The reasons: before Payload 3.95.0 a failed `COMMIT` looks like success, an earlier Next.js 16 is outside the range of Payload itself, and Zod 4.5 keeps the last parsed value of a recursive schema in memory. Payload 3.97.0 and Next.js 16.5.2 or later are recommended.

  **`payload-fields` with `payload-schema`.** Before, the optional peer was `>=3.0.0`. Now it is `^4.0.0`: `payload-fields` 5 works with `payload-schema` 4, the two majors of this release. Update both packages together.

  **`payment` with `payload-hooks`.** Before, the optional peer was `^3.2.0`. Now it is `^4.0.0`, so `payload-hooks` 3 gives a peer conflict. Update both packages together.

  **`payment` and `sms` with `payload-operations`.** An application that builds its client with `createOperationsClient` updates `@nexload-sdk/payload-operations` to 3 in the same step. Version 2 refuses the new contracts when the client is created, with `Invalid operation leaf: payment.listMethods.async` or `sms.claimMessages.async`. `payload-operations` is a normal dependency of both packages, not a peer, so the package manager installs a second copy and does not warn.

  **`payload-fields` and the calendar.** The Persian calendar comes from `@daypicker/persian` 10 and `react-day-picker` 10. Before, `react-day-picker/persian` of version 9. An application that uses the calendar itself changes the import:

  ```ts
  import { DayPicker } from "react-day-picker/persian"; // before
  import { DayPicker } from "@daypicker/persian"; // after
  ```

  **Localized numbers.** Payload 3.90 and later refuses an update with `locale: "all"` in a collection that has a localized number field, `moneyField` included, also when the save does not touch the field. Write one locale at a time:

  ```ts
  // before
  await payload.update({
    collection,
    id,
    data: { price: { fa: 7, en: 8 } },
    locale: "all",
  });
  // after
  await payload.update({ collection, id, data: { price: 7 }, locale: "fa" });
  await payload.update({ collection, id, data: { price: 8 }, locale: "en" });
  ```

  **`payload-editor` collections.** Payload 3.90 and later enforces `allowedCollections` of `upload` and `relationship` on the server. A save that holds a node of another collection is refused, and such a node is not populated. Before you narrow the list, move or remove the nodes of the collections that leave it.

  **`payload-editor` and Lexical.** Payload 3.90 moved Lexical from 0.41 to 0.50. Import Lexical in your own `extendFeatures` through `@payloadcms/richtext-lexical/lexical/*`, not from `lexical` or `@lexical/*`.

  The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- 1605be6: Keep the cursor in the Admin inputs, and give the page and the styles of the host control over the fields.

  |                                                                                                     | Before                                                         | After                                                                                                 |
  | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
  | Typing in the middle of a date or an amount                                                         | the cursor jumps to the end                                    | it stays                                                                                              |
  | `125,5` typed or pasted as an amount                                                                | `1255`                                                         | unreadable, the save is refused                                                                       |
  | Amount that the config or the permissions lock                                                      | a read-only `<input>`                                          | `<span class="money-field__text">`                                                                    |
  | Message about an unreadable amount or date                                                          | after the input, with each key                                 | before the input, after the press or the key that leaves the field; still a direct child of the field |
  | Date input                                                                                          | `dir="ltr"`                                                    | the direction of the page                                                                             |
  | Placeholder of an empty date                                                                        | `yyyy/MM/dd`                                                   | an example such as `۱۴۰۵/۰۱/۳۱`, or `admin.placeholder`                                               |
  | Calendar style                                                                                      | outside a cascade layer                                        | in `@layer payload-default`                                                                           |
  | Clear button while the form loads or saves                                                          | gone                                                           | disabled                                                                                              |
  | `admin.className`, `style`, `width` and `placeholder` of a slug, date, amount or Iranian text field | ignored                                                        | used                                                                                                  |
  | `IRR` field shown in toman                                                                          | the last digit in rials is hidden, and an undone edit loses it | one decimal in the input                                                                              |
  | A linked cell in a list in a drawer                                                                 | opens the whole document                                       | chooses the row                                                                                       |
  | A failed slug generator                                                                             | nothing to see                                                 | a message below the button                                                                            |

  What to do, in the CSS and the tests of your panel:

  ```css
  /* before */
  .money-field:has(> input:read-only) {
    background: none;
  }
  .jalali-date-field__input {
    direction: rtl;
  }
  .jalali-date-field > p[role="alert"] {
    order: -1;
  }

  /* after: the last two rules can go */
  .money-field:has(> .money-field__text) {
    background: none;
  }
  ```

  - `.money-field > input + span` does not match a locked amount. Use `.money-field__currency`.
  - A class that you set in `admin.className` now reaches the page. Check that its rules fit.
  - Rules for the calendar can move into a layer of your own. The ones without a layer still win.
  - A test that expects the message while somebody types must leave the field first.

  New classes: `money-field__text`, `money-field__currency`, `money-field__error`, `jalali-date-field__error`, `slug-field-component__control` and `slug-field-component__error`. The amount is in the first HTML of the server now.

- 1605be6: Read date text and bounds in the time zone of the field, and tell Jalali text from Gregorian text. The time zone of the server no longer counts. With `timeZone: "Asia/Tehran"`:

  |                                                                    | Before                                               | After                                                           |
  | ------------------------------------------------------------------ | ---------------------------------------------------- | --------------------------------------------------------------- |
  | `"1404-07-02"`                                                     | a Gregorian date in the year 1404                    | 2 Mehr 1404                                                     |
  | `"2025/09/24"`, also typed in the Admin                            | a Jalali date in the year 2025                       | refused                                                         |
  | `"2025-09-24"` typed in the Admin                                  | a Jalali date in the year 2025                       | refused                                                         |
  | `"2025-09-24T10:00"`                                               | 10:00 on the clock of the server                     | 10:00 in Tehran                                                 |
  | `"2025-09-24"` with `dayOnly` or `monthOnly`                       | midnight in UTC                                      | noon in Tehran, of that day or of the first of its Jalali month |
  | `"2025-09-24"` with `dayAndTime`                                   | midnight in UTC                                      | midnight in Tehran                                              |
  | `"1404/07/02 25:00"` with `dayOnly`                                | the wrong time is ignored                            | refused                                                         |
  | `max: "2025-09-24"` with `dayOnly`                                 | refuses that day                                     | allows that day                                                 |
  | `max: "2025-09-24"` with `dayAndTime` or `timeOnly`                | refuses everything after 00:00 of that day           | allows the whole day                                            |
  | `min: "2025-09-24"` with `monthOnly`                               | refuses Mehr, which began on 23 September            | allows Mehr                                                     |
  | `max: "2025-09-24T10:00"` with `dayOnly`                           | refuses that day, which is stored as noon            | ignores the time and allows that day                            |
  | `max: "1404/07/02"` or `"1404-07-02"`                              | a Gregorian bound, which refuses every date of today | a Jalali bound                                                  |
  | `max: "2025/09/24"` or `"1404-07-02 10:00"`                        | a Gregorian bound                                    | throws `Invalid Jalali date bounds.` when the module loads      |
  | `"\u200e1404/07/02"`, with an invisible mark of right-to-left text | refused                                              | 2 Mehr 1404, also in the Admin input and the list filter        |

  What to do:

  - Write a Gregorian date with dashes, and a Jalali date with a time with slashes.
  - Look at each `min` and `max` without a time, in every appearance. A bound now allows its whole day, or its whole month with `monthOnly`.
  - Remove a day that you added to `max` of a `dayOnly` field, because the last day was refused:

    ```ts
    jalaliDateField({ name: "day", max: "2025-09-25" }); // before: 24 September was the last day
    jalaliDateField({ name: "day", max: "2025-09-24" }); // after, or max: "1404/07/02"
    ```

  - Write the time where `max` of a `dayAndTime` field is an exact end. Without it, the field accepts one more day than before:

    ```ts
    jalaliDateField({
      name: "deadline",
      pickerAppearance: "dayAndTime",
      max: "2025-09-25",
    }); // before: the end was 00:00 of 25 September
    jalaliDateField({
      name: "deadline",
      pickerAppearance: "dayAndTime",
      max: "2025-09-25T00:00",
    }); // after, for the same end
    ```

  - Check clients that send text without `Z` or an offset. An instant with one of them is stored as before.
  - Look for stored dates in the Gregorian years 1200 to 1599. They came from Jalali text with dashes.

  The calendar of the Admin now offers no day outside `min` and `max`.

- 8854f64: Store a localized Iranian text field in its canonical form with `locale: "all"` too, and leave a unique one out of a duplicate.

  |                                                                                                               | Before                                                                     | After                                  |
  | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------- |
  | `create({ locale: "all", data: { mobile: { fa: "+98 912 345 6789" } } })` with a localized field              | the text of the client stored                                              | `09123456789` stored                   |
  | A duplicate of a document with a unique mobile, landline, national code, legal ID, postal code, card or Sheba | refused as an invalid number, or stored as `09123456789 - Copy` in a draft | the field is empty                     |
  | The same, when the field is also required                                                                     | refused as an invalid number                                               | refused with "This field is required." |
  | `z.input` of a `schemaFields` field, Iranian text or not                                                      | `unknown`                                                                  | typed like the value                   |

  What to do:

  - Send a new value with the duplicate of a document that has a required unique Iranian text field: `payload.duplicate({ collection, id, data: { mobile } })`. Without one it is refused with "This field is required.".
  - Set `overrides: { hooks: { beforeDuplicate: [...] } }` where a copy needs another value. A hook that you set there works as before.
  - Look for drafts that hold a number with " - Copy" at its end.
  - Write one locale at a time when the container is localized and not the field, such as `{ type: "group", localized: true }` or a named tab. Payload runs no hook for each locale in it, so `locale: "all"` still stores the text of the client there.

  - Fix the new type errors where a form or a typed client passes a value of the wrong type to a schema built with `schemaFields`. Such a value was already refused at run time.

  A unique `ltrTextField` still gets " - Copy" from Payload.

- 1605be6: Read the text of an amount exactly, or refuse it. Before, Payload stored the digits before the first separator or word, and the parser joined groups of any length.

  |                                                                                  | Before                                | After                                              |
  | -------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------- |
  | `create({ data: { price: "125,000 تومان" } })` with `payloadFieldsPlugin()`      | `125` stored                          | refused at `price`                                 |
  | `"125هزار"` or `"125_000"` with the plugin                                       | `125` stored                          | refused                                            |
  | `"125,5"` or `"1,2,3"` with the plugin                                           | `1255` or `123` stored                | refused                                            |
  | `"1,250.50"` for an integer amount, with the plugin                              | `1` stored                            | refused; a draft without validation keeps `1250.5` |
  | `"125,000"` in a group without a name                                            | `125` stored                          | `125000` stored                                    |
  | `parseMoneyToMinorUnits("125,5", "IRT")`                                         | `1255`                                | throws a `TypeError`                               |
  | `parseMoneyToMinorUnits("۱۲۵،۰۰۰", "IRT")`, Persian comma                        | throws a `TypeError`                  | `125000`                                           |
  | `moneyField({ display: { digits: "latin" } })`                                   | Persian digits                        | Latin digits                                       |
  | "Equals 1250" in the list filter of an `IRR` field with `displayCurrency: "IRT"` | finds 1,250 rials, shown as 125 toman | finds 1,250 toman                                  |

  What to do:

  - Send a number of minor units, or text whose separators stand between groups of three digits:

    ```ts
    await payload.create({
      collection: "products",
      data: { price: "125,000 تومان" },
    }); // before
    await payload.create({ collection: "products", data: { price: 125000 } }); // after
    ```

  - Pass raw text to `parseMoneyToMinorUnits`. Code that strips separators first brings the wrong amounts back:

    ```ts
    parseMoneyToMinorUnits(text.replaceAll(",", ""), "IRT"); // before
    parseMoneyToMinorUnits(text, "IRT"); // after; a TypeError means "not an amount"
    ```

  - Remove `digits: "latin"` where the panel must keep Persian digits. A `locale` that you set still wins.
  - Run `pnpm payload generate:importmap` for the new list filter, `@nexload-sdk/payload-fields/admin/money-filter`. It reads an amount in the currency that the list shows. Until then, and for an amount in any container (a group, a tab, a `row` or a `collapsible`, with or without a name), Payload shows its own filter, which takes minor units of the stored currency. Links with a filter keep their meaning, because the query still holds minor units.
  - Send `blockType` with each row of a `blocks` field. Without it an amount is read only when every block that has the name uses it as an amount.
  - Look for amounts that an older version cut, for example prices under 1,000 in a table of large ones.

  The plugin is still needed for text: without it Payload stores `"125,000"` as `125` before any hook of the field runs. It does not read money in the blocks of a rich text.

  Fixed: a negative amount reads its own text again, and with Latin digits its minus stays in front of the digits in an RTL panel. A refusal names a field whose label is a function by that label. `formatMoney` keeps its last 50 number formats, so a list no longer builds one for each cell.

- 1605be6: Never store an empty slug, find a free slug with one query, and keep the slug of every locale free.

  |                                                                                                  | Before                                                                   | After                                                                                                      |
  | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
  | A title without a letter or a digit, such as `"!!!"`, on a create                                | `""` stored, and the second such document is refused                     | `null`                                                                                                     |
  | The same title on an update                                                                      | `""` stored                                                              | the stored slug stays                                                                                      |
  | A cleared slug                                                                                   | `""`                                                                     | `null`                                                                                                     |
  | The 51st equal slug                                                                              | the save fails                                                           | a random suffix, such as `-3f9c1a7e`                                                                       |
  | A slug that a document in the trash has                                                          | the save fails                                                           | the next number                                                                                            |
  | A taken slug when an `afterRead` hook changes the slug that is read                              | a number                                                                 | a random suffix                                                                                            |
  | Drafts with one title from `drafts.autosave` that are published together from the list           | all of them stay drafts                                                  | each gets its number                                                                                       |
  | A publication in one locale when another document has the slug of another locale                 | refused at `slug`, without the name of the locale                        | the other locale gets the next number                                                                      |
  | A duplicate of a document with a localized slug                                                  | `Novel - Copy` in the other locales, and the second duplicate is refused | `Novel-2`, `Novel-3`                                                                                       |
  | A create or update with `locale: "all"` and localized fields                                     | `null`, or the slug as it was typed; a search key becomes `""`           | each locale is stored like a save of its own                                                               |
  | `regenerateOnSourceChange: false`, and the title comes after the first save or in another locale | no slug                                                                  | a slug from that title                                                                                     |
  | A `generator` that gives no slug                                                                 | an empty slug                                                            | `500` with a log record, and a message in the Admin                                                        |
  | A query for each update                                                                          | always, and up to 50 for a new slug                                      | none when the slug stays, else one, and one for each other locale that a publication or a duplicate stores |
  | Length of `schemaFields.ltrText`                                                                 | code points: `"👍"` counts 1                                             | UTF-16 units, as in Payload: `"👍"` counts 2                                                               |

  What to do:

  - Look for `null` too. An old row keeps its `""` until its next save:

    ```ts
    // before
    where: {
      slug: {
        equals: "";
      }
    }
    // after
    where: {
      or: [{ slug: { equals: null } }, { slug: { equals: "" } }];
    }
    ```

  - Remove hooks that turn an empty slug into `null`. On MongoDB, test two documents without a slug: its unique index can count `null` as a value.
  - Run a save again when it is refused at the slug: two requests at the same moment can still choose the same one, and the unique index refuses the second.
  - Use a function for `regenerateOnSourceChange` together with `drafts.autosave`, such as `(storedDocument) => !storedDocument.publishedAt`. With `false` the first title that an autosave sends, maybe half of it, now gives the slug for good. Before, such a document had none.
  - Save the documents again that a write with `locale: "all"` left without a slug or a search key, but no published document that has a newer draft:

    ```ts
    await payload.update({ collection: "books", id, data: {}, locale: "all" });
    ```

  - Write one locale at a time when the container is localized and not the field, such as `{ type: "group", localized: true }` or a named tab. Payload runs no hook for each locale in it, so `locale: "all"` still leaves the slug and the search key `null` there.
  - Raise `maxLength` of `schemaFields.ltrText` where people write emoji up to the limit. The schema now also uses `minLength` and `maxLength` of its `overrides`.
  - Rebuild the stored keys of `searchKeyField`, because `@nexload-sdk/persian` builds other keys now. Do it after every service runs the new version. The README has one statement for PostgreSQL that saves no document. Do not use `payload.update` for a published document that has a newer draft: it would lose its publication.

  A draft whose slug another document took in the meantime now gets a suffix when it is published.

  `./schema` imports Zod as a namespace. A browser bundle of it goes from 502,983 to 147,689 bytes (esbuild, minified).

### Minor Changes

- 1605be6: Add a Jalali list filter and Jalali dates for existing fields.

  - `payloadFieldsPlugin({ jalaliDates: true })` gives every date of the config the Jalali input, cell and list filter: collections with their timestamps, globals, shared blocks and the dates of earlier plugins. It adds no field, column or index. `{ timeZone, display, field }` changes it, and `field` can leave a date out.
  - `withJalaliDates(fields, options)` does the same for one list of fields.
  - `jalaliDateField` has a list filter, `@nexload-sdk/payload-fields/admin/jalali-date-filter`. Remove `disableListFilter` where you set it because of the Gregorian filter. Payload shows it only for top-level fields.
  - `searchKeyField({ index: false })` leaves out the B-tree index. On PostgreSQL the save of a key over some 1,300 Persian characters can fail with it.

  Run `pnpm payload generate:importmap` after the update. Until then Payload shows its own filter.

### Patch Changes

- Updated dependencies [0c0011f]
- Updated dependencies [0c0011f]
- Updated dependencies [7dc5ddf]
- Updated dependencies [7dc5ddf]
- Updated dependencies [7dc5ddf]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
- Updated dependencies [e771ab1]
  - @nexload-sdk/persian@2.0.0
  - @nexload-sdk/payload-schema@4.0.0

## 4.3.0

### Minor Changes

- c918c57: Repair the Admin fields for dates, amounts and slugs. No stored format, option name, import path or peer range changes, and no migration or new import map is needed. The Admin looks and behaves differently without any new option, and some saves that went through before are now refused, so read "What to do on the upgrade".

  ### What to do on the upgrade
  - **CSS for the Admin:** the date input now sits in `.jalali-date-field__control`, so `.jalali-date-field > input` matches nothing. The calendar is in the page only while it is open. A read-only date and a closed slug are text without an `input`. The classes are `jalali-date-field__control`, `__input`, `__calendar`, `__text` and `__clear`, and `slug-field-component__text`. `data-side` on `__calendar` is `below` or `above`: a space between input and calendar needs a rule for each side. The message of an unreadable amount or date is a `p[role="alert"]`, not `.field-error`, so a rule such as `.money-field:has(> .field-error)` misses it; use the class `error` of the field.
  - **Browser tests:** open the calendar with a click on the input or `ArrowDown`, and open the slug with its button before typing. After a day is chosen, the focus is in the input, or on `.jalali-date-field__control` when it was chosen by touch. A date input with a calendar has the role `combobox`, not `textbox`. The clear button of a date is named after its field, for example "Clear Deadline", and the slug button after its own, "Edit Slug", unless `labels.change` names it. The id of a nested money input is now `field-rows__0__price`, not `field-rows.0.price`.
  - **Code that reads the form state** (`useFormFields`, `admin.condition`): a date or money field holds the word `UNREADABLE_ENTRY` (`"ناخوانا"`) while its text cannot be read. Before, the money field held the typed text and the date field its old value.
  - **Your own `beforeValidate` hooks** run before the refusal. The hook of a date field sees `UNREADABLE_ENTRY`. The hook of a money field receives `NaN`, because Payload runs `parseFloat()` before the hooks.
  - **Drafts and autosave:** an unreadable date or amount now refuses the whole save, also in a draft, so an autosave stores nothing until the field is corrected or emptied.
  - **Code that writes drafts:** date strings that are neither ISO nor Jalali, such as `09/24/2025`, are refused in drafts too. 4.2.0 stored them there and refused them only on a validated save.
  - **`admin.readOnly`:** the date, money, slug and Iranian text fields ignored it and now obey it. Check that no field that staff must edit has it.
  - **Code that updates documents with a slug:** see "Slugs".
  - **Browser bundles:** the package loads `payload` when it refuses a value. The `browser` entry of `package.json` keeps `payload` out of browser bundles; a bundler that ignores this entry can no longer bundle the package root, `./date`, `./money` or `./schema` for a browser. A server bundle that includes the factories gets a part of `payload`.

  ### New options and exports
  - `calendarYearsAhead` for `jalaliDateField` and `jalaliDateRangeField`: how many Jalali years after the current one the calendar offers. The default is `0`. It does not limit typed dates.
  - `labels` for `slugField`: the texts of the slug button.
  - `regenerateOnSourceChange` also takes a function, type `SlugFollowRule`. It gets the document as it was before the save and must answer synchronously. It is not asked on a create. `SlugHookOptions.regenerateOnSourceChange` has the same wider type.
  - `UNREADABLE_ENTRY`, exported from the package root.

  ### Dates and amounts
  - A list with a Jalali date column no longer crashes with `RangeError: Invalid time value`.
  - An amount typed in the Admin that cannot be read is no longer cut down to a number: `125هزار` and `125 تومان` were stored as `125`. The server refuses the save and names the field, one unreadable field at a time. This also holds where Payload skips validation: in drafts, and for a field whose `admin.condition` fails.
  - An unreadable amount shows its message while somebody types, like a date. The message has `role="alert"`, the input `aria-invalid`, and `.money-field` the class `error`. A lone minus or a decimal sign at the end shows it until the next digit.
  - When Payload mounts the field again, after a tab change or when a row moves, the input shows «ناخوانا» or "Unreadable" instead of the typed text.
  - After an array row is removed or moved, the money and Iranian text fields write to their own row.
  - An amount that an older version stored as `NaN` is shown as unreadable, not as empty. A draft save that leaves it as it is still goes through.

  ### Calendar
  - It is closed at first. A click on the input or `ArrowDown` opens it. A chosen day, Escape, or a click or focus outside closes it. In a drawer, the first Escape closes only the calendar.
  - It floats over the content. It opens below the input, and above only when it fits there and not below. The page does not move, and every month shows six weeks. Where a container cuts it off, set `--jalali-date-calendar-position: static`.
  - A second click on the chosen day no longer clears the date; the clear button does.
  - A double click on the input chooses no day, and a double click on a day does not press what lies under the calendar.
  - A read-only date is plain text, or `—` when it is empty.

  ### Slugs
  - The Admin shows the slug as text with one button («ویرایش» or "Edit"), also when it is unlocked. The button opens the input, and there it builds the slug from the source, now without a `generator` too. It is off while the source gives no slug.
  - Typing or building a slug takes the lock off. Nobody can lock the slug again in the Admin, so it no longer follows its source. A save through the API with `slugLock: true` locks it again.
  - The error, the description and the marks for required and localized are visible now.
  - **An update without the lock uses the stored lock.** Before, it counted as locked. For an unlocked slug this means: an update with only a new title keeps the slug (it was replaced when the slug follows its source), and an update with only a new slug stores it (it was ignored, although the answer was a success). While the stored lock is on, a new slug is still ignored: send `slugLock: false` with it.
  - For the same reason, an update of an unlocked document with `slug: null` or `""` and no lock now clears the slug; 4.2.0 kept the old one.
  - A duplicate also copies `slugLock: false`, so the copy of a document with a typed slug does not follow its own title. In the Admin this was so before. `overrides: { lock: { hooks: { beforeDuplicate: [() => true] } } }` prevents that. Where Payload knows the field option `disableDuplicate` (3.94.2 does, 3.86.0 ignores it), `overrides: { lock: { disableDuplicate: true } }` does the same.

  ### Known limits
  - `locale: "all"` with a localized **group**: Payload does not run the field hooks inside it, so an unreadable value there is not refused, as before.
  - Restoring an old version as a draft is refused when that version holds an unreadable amount and the document has been repaired since.
  - An unreadable text typed over a stored `NaN` is not refused; the `NaN` stays.

## 4.2.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.
- Updated dependencies
- Updated dependencies [20a52f0]
  - @nexload-sdk/persian@1.2.0

## 4.1.0

### Minor Changes

- 19bc082: Add `searchKeyField` (root and `@nexload-sdk/payload-fields/search` subpath) to maintain a hidden, read-only, indexed Persian search key field from source fields via `toSearchIndexText`.

### Patch Changes

- 92e8c29: Add license metadata (MIT) and repository info to the packages that lacked it. Healthcheck adapters now accept compatible core versions through a caret range instead of an exact pin.
- Updated dependencies [19bc082]
  - @nexload-sdk/persian@1.1.0
  - @nexload-sdk/payload-schema@3.0.0

## 4.0.0

### Major Changes

- caf9e51: ### Breaking Changes & Migration
  1. **ESM-only & Payload baseline:** Package is now strictly ESM-only and targets `payload` and `@payloadcms/ui` `>=3.85.0 <4.0.0` (React 19).
  2. **Package location:** Moved to `packages/payload-fields` in the monorepo.
  3. **Slugs unique by default:** `slugField` now creates unique indexes and checks for collisions (`-2`, `-3` suffixes) for top-level slugs. Existing database duplicates must be resolved before migration, or pass `unique: false`. Slugs inside arrays/groups receive character formatting only.
  4. **Jalali timezone stability:** `jalaliDateField` with `dayOnly` or `monthOnly` now stores canonical noon in `timeZone` (default `Asia/Tehran`), preventing browser timezone drift.
  5. **Admin language-aware messages:** Field validation messages now follow `req.i18n.language` or `useTranslation()` (`fa*` -> Persian, otherwise English; v3 was always Persian).
  6. **Money API string normalization:** `payloadFieldsPlugin()` is REQUIRED when sending money values as strings (e.g. Persian digits or thousands-separated strings) via REST or Local API, because Payload's core parses number fields before field hooks. Plain numbers work without the plugin.
  7. **Payload Import Map:** Regenerate your Payload Import Map (`pnpm payload generate:importmap`) after upgrading to resolve new and updated Admin component paths.
  8. **Optional schema adapter:** `./schema` subpath exposes `schemaFields` for `@nexload-sdk/payload-schema`. In 4.0, `iranAddressField` and `jalaliDateRangeField` are not included in `./schema`.

  ### New
  - Iranian contact and identity fields: `iranMobileField` (national or E.164), `iranLandlineField`, `nationalCodeField`, `legalIdField`, `postalCodeField`.
  - Banking and utility fields: `bankCardField`, `shebaField`, `ltrTextField`, `sortOrderField`.
  - Structured address group: `iranAddressField` with 31 Iranian provinces, city, address line, postal code, and optional recipient fields.
  - Paired Jalali date range: `jalaliDateRangeField` with order validation.
  - Schema adapter: `@nexload-sdk/payload-fields/schema` exporting `schemaFields`.
  - Cell components for list views: `MoneyCell`, `FormattedCell`, `JalaliDateCell`.

### Minor Changes

- 6875785: Set `order = 900` (`PAYLOAD_FIELDS_PLUGIN_ORDER`) and `slug = "nexload-fields"` on `payloadFieldsPlugin` so Payload applies it after plugins that add collections.

### Patch Changes

- a8cae4a: Log slug generator failures once through `req.payload.logger` (`payload_fields.slug.generation_failed`) before responding 500.
- Updated dependencies [0f84db8]
- Updated dependencies [f4c1346]
  - @nexload-sdk/payload-schema@3.0.0
  - @nexload-sdk/persian@1.0.0

## 3.1.0

### Minor Changes

- df4443b: republish

## 3.0.0

### Major Changes

- 19ae881: Rebuild Payload field factories around managed Unicode slugs, Jalali dates, integer minor-unit money values, and server-side slug generation. Month-only Jalali selections now persist the first Jalali day of the selected month at canonical local noon. Slug generation rejects malformed or inherited registry keys, and locked slugs retain their prior value when a source is cleared with null. Documented `./slug`, `./date`, and `./money` server subpaths now ship executable ESM and CommonJS outputs.

## 2.0.1

### Patch Changes

- 3dd0f8c: Rebuild HealthCheck Package

## 2.0.0

### Major Changes

- 8e2ccd3: rebuild all with ai

## 1.0.6

### Patch Changes

- 375efd2: update deps and rebuild

## 1.0.5

### Patch Changes

- 45f667b: rebuild bundler

## 1.0.4

### Patch Changes

- 4cd35f4: update deps

## 1.0.3

### Patch Changes

- b48c35b: update deps

## 1.0.2

### Patch Changes

- 3367298: fix export paths

## 1.0.1

### Patch Changes

- 453828a: fix export path

## 1.0.0

### Major Changes

- a3a7a72: update
