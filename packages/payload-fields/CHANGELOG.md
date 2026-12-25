# @nexload-sdk/payload-fields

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
