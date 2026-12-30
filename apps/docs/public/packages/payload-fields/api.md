# API Reference & Compatibility

Public API symbol reference, factory function signatures, and compatibility matrix for Payload Fields.

**Topic:** api
**Package:** `@nexload-sdk/payload-fields` v4.3.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-fields/api/
The complete public API symbol inventory is generated automatically from package source exports:

## Functions

### `JalaliDateFilter`

```ts
JalaliDateFilter({ name, appearance, display, timeZone, calendarYearsAhead, }: Props) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/jalali-date-filter`

The filter of a Jalali date in the list view of Payload.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/jalali-date-filter.tsx#L101)

### `MoneyFilter`

```ts
MoneyFilter({ name, currency, display, displayCurrency, }: Props) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/money-filter`

The filter of an amount in the list view of Payload. It reads the text like the input of the field, in the currency that the list shows.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/money-filter.tsx#L38)

### `bankCardField`

```ts
bankCardField(options?: BankCardFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/bank/index.ts#L16)

### `formatJalaliDate`

```ts
formatJalaliDate(value: JalaliDateValue, options?: JalaliDateDisplayOptions) => string | null
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/format-date.ts#L11)

### `formatMoney`

```ts
formatMoney(value: number | null | undefined, currency: MoneyCurrency, display?: MoneyDisplayOptions) => string | null
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/format-money.ts#L79)

### `iranAddressField`

```ts
iranAddressField(options?: IranAddressFieldOptions) => GroupField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/address/index.ts#L17)

### `iranLandlineField`

```ts
iranLandlineField(options?: IranLandlineFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/contact/index.ts#L32)

### `iranMobileField`

```ts
iranMobileField(options?: IranMobileFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/contact/index.ts#L14)

### `jalaliDateField`

```ts
jalaliDateField(options: JalaliDateFieldOptions) => DateField
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/index.ts#L44)

### `jalaliDateRangeField`

```ts
jalaliDateRangeField(options?: { start?: string; end?: string; pickerAppearance?: JalaliPickerAppearance; timeZone?: string; calendarYearsAhead?: number; required?: boolean; labels?: { start?: { fa: string; en: string; }; end?: { fa: string; en: string; }; }; }) => RowField
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/index.ts#L112)

### `legalIdField`

```ts
legalIdField(options?: LegalIdFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/identity/index.ts#L34)

### `ltrTextField`

```ts
ltrTextField(options: LtrTextFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/common/index.ts#L28)

### `moneyField`

```ts
moneyField(options: MoneyFieldOptions) => NumberField
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/index.ts#L27)

### `nationalCodeField`

```ts
nationalCodeField(options?: NationalCodeFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/identity/index.ts#L18)

### `parseMoneyToMinorUnits`

```ts
parseMoneyToMinorUnits(input: string, currency: MoneyCurrency) => number
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Reads the text of one amount without its currency. A separator must stand between groups of three digits, so "125,5"
is refused and never read as 1255.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/format-money.ts#L53)

### `payloadFieldsPlugin`

```ts
payloadFieldsPlugin(options?: PayloadFieldsPluginOptions) => Plugin
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/plugin.ts#L46)

### `postalCodeField`

```ts
postalCodeField(options?: PostalCodeFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/identity/index.ts#L50)

### `resolveCurrency`

```ts
resolveCurrency(currency: MoneyCurrency) => MoneyCurrencyDefinition
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/format-money.ts#L19)

### `searchKeyField`

```ts
searchKeyField(o: SearchKeyFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/search`

Hidden, read-only text field, indexed by default, that maintains a normalized Persian search key
from the given source fields on every create/update. A save with `locale: "all"` gives a localized key the text
of each locale, and any other key the texts of all of them.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/search/index.ts#L25)

### `shebaField`

```ts
shebaField(options?: ShebaFieldOptions) => TextField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/bank/index.ts#L32)

### `slugField`

```ts
slugField(options?: SlugFieldOptions) => SlugFieldResult
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/slug`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/slug/index.ts#L23)

### `sortOrderField`

```ts
sortOrderField(options?: SortOrderFieldOptions) => NumberField
```

**Exported from:** `@nexload-sdk/payload-fields`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/common/index.ts#L63)

### `toFilterValue`

```ts
toFilterValue(text: string, operator: string, options: DateOptions) => string | null
```

**Exported from:** `@nexload-sdk/payload-fields/admin/jalali-date-filter`

The value of a filter for the text of a person, or `null` when the text cannot be read. A day stands for its first or its
last millisecond, as the operator needs. For an equal value it is the day itself, which Payload compares as a whole. A list
cannot hold a day, so it holds the instants that this package and the date input of Payload store for it.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/jalali-date-filter.tsx#L76)

### `toStoredJalaliInstant`

```ts
toStoredJalaliInstant(picked: { year: number; month: number; day: number; hour?: number; minute?: number; }, appearance: JalaliPickerAppearance, timeZone?: string) => string
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/stored-instant.ts#L5)

### `withJalaliDates`

```ts
withJalaliDates(fields: Field[], options?: JalaliDatesOptions) => Field[]
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Gives existing date fields the Jalali input, cell and list filter, at every depth, and stores date text like
`jalaliDateField`. A component of the field stays. Fields of the factories, fields with `timezone` and those for which
`options.field` returns `false` do not change, and neither does the given config.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/jalali-dates.ts#L202)

### `withJalaliTimestamps`

```ts
withJalaliTimestamps<T extends Field[]>(fields: T, options?: JalaliTimestampsOptions) => Field[]
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public function exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/index.ts#L149)

## Constants

### `FormattedCell`

```ts
FormattedCell({ kind, ...props }: DefaultCellComponentProps & { kind: ValidatedTextKind; }) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/formatted-cell`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/formatted-cell.tsx#L12)

### `IRR`

```ts
IRR: Readonly<MoneyCurrencyDefinition>
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/format-money.ts#L16)

### `IRT`

```ts
IRT: Readonly<MoneyCurrencyDefinition>
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/format-money.ts#L17)

### `JalaliDateCell`

```ts
JalaliDateCell({ display, ...props }: DefaultCellComponentProps<DateFieldClient, JalaliDateValue> & { display?: JalaliDateDisplayOptions; }) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/jalali-date-cell`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/jalali-date-cell.tsx#L8)

### `JalaliDateFieldComponent`

```ts
JalaliDateFieldComponent({ field, path: providedPath, appearance, display, timeZone, calendarYearsAhead, min, max, readOnly: readOnlyProp, }: DateFieldClientProps & Props) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/jalali-date-field`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/jalali-date-field.tsx#L82)

### `MoneyCell`

```ts
MoneyCell({ currency, display, displayCurrency, ...props }: DefaultCellComponentProps & Props) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/money-cell`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/money-cell.tsx#L10)

### `MoneyFieldComponent`

```ts
MoneyFieldComponent({ field, path: providedPath, currency, display, displayCurrency, readOnly: readOnlyProp, }: NumberFieldClientProps & Props) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/money-field`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/money-field.tsx#L20)

### `PAYLOAD_FIELDS_PLUGIN_ORDER`

```ts
PAYLOAD_FIELDS_PLUGIN_ORDER: 900
```

**Exported from:** `@nexload-sdk/payload-fields`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/plugin.ts#L44)

### `SlugFieldComponent`

```ts
SlugFieldComponent({ field, path: providedPath, source, lockName, generator, labels, readOnly: readOnlyProp, }: TextFieldClientProps & Props) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/slug-field`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/slug-field.tsx#L33)

### `UNREADABLE_ENTRY`

```ts
UNREADABLE_ENTRY: "ناخوانا"
```

**Exported from:** `@nexload-sdk/payload-fields`

The date and money fields put this word into the form state in place of a text they cannot read.
It holds no digit, so the server cannot take a part of it for a value: it refuses the save and names the field.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/internal/unreadable-entry.ts#L5)

### `ValidatedTextFieldComponent`

```ts
ValidatedTextFieldComponent({ field, path: providedPath, readOnly, kind, }: TextFieldClientProps & { kind: ValidatedTextKind; }) => JSX.Element
```

**Exported from:** `@nexload-sdk/payload-fields/admin/validated-text-field`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/admin/validated-text-field.tsx#L12)

### `formatSlug`

```ts
formatSlug(value: string) => string
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/slug`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/slug/format-slug.ts#L47)

### `formatSlugHook`

```ts
formatSlugHook(options: SlugHookOptions) => FieldHook
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/slug`

Gives the slug to store. It is never an empty text: a source or an entry that gives no slug is stored as `null`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/slug/format-slug.ts#L53)

### `schemaFields`

```ts
schemaFields: SchemaFields
```

**Exported from:** `@nexload-sdk/payload-fields/schema`

Public constant exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/schema/index.ts#L138)

## Types

### `BankCardFieldOptions`

```ts
type BankCardFieldOptions = FieldOptions;
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/bank/index.ts#L14)

### `FieldOptions`

```ts
type FieldOptions = {
  name?: string;
  label?: { fa: string; en: string };
  required?: boolean;
  unique?: boolean;
  overrides?: Partial<TextField>;
};
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/common/index.ts#L9)

### `IranAddressFieldOptions`

```ts
type IranAddressFieldOptions = {
  name?: string;
  label?: { fa: string; en: string };
  required?: boolean;
  recipient?: boolean;
  overrides?: Partial<GroupField>;
};
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/address/index.ts#L9)

### `IranLandlineFieldOptions`

```ts
type IranLandlineFieldOptions = FieldOptions;
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/contact/index.ts#L30)

### `IranMobileFieldOptions`

```ts
type IranMobileFieldOptions = FieldOptions & {
  storage?: "national" | "e164";
};
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/contact/index.ts#L10)

### `JalaliDateDisplayOptions`

```ts
type JalaliDateDisplayOptions = {
  dateStyle?: "short" | "medium" | "long" | "full"
  timeStyle?: "short" | "medium"
  digits?: "persian" | "latin"
  timeZone?: string
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/format-date.ts#L4)

### `JalaliDateFieldOptions`

```ts
type JalaliDateFieldOptions = {
  name: string
  pickerAppearance?: JalaliPickerAppearance
  display?: JalaliDateDisplayOptions
  timeZone?: string
  /**
   * The first allowed date, as Gregorian text (`2025-09-24`, `2025-09-24T10:00`, also with an offset) or Jalali text (`1404/07/02`, `1404-07-02`).
   * Without a time it allows the whole day, or the whole month for `monthOnly`. A Jalali date with a time needs slashes:
   * `1404/07/02 10:00`. The factory throws for any other text.
   */
  min?: string
  /** The last allowed date, read like `min`. */
  max?: string
  /** Jalali years after the current one that the Admin calendar offers. Default `0`. Typed dates are not limited. */
  calendarYearsAhead?: number
  label?: { fa: string, en: string }
  required?: boolean
  overrides?: Partial<DateField>
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/index.ts#L18)

### `JalaliDateValue`

```ts
type JalaliDateValue = Date | string | number | null | undefined;
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/format-date.ts#L3)

### `JalaliDatesOptions`

```ts
type JalaliDatesOptions = {
  timeZone?: string
  display?: JalaliDateDisplayOptions
  /** Called for each date field. `false` leaves the field as it is; an object changes this one field. */
  field?: (field: DateField) => false | undefined | { display?: JalaliDateDisplayOptions, pickerAppearance?: JalaliPickerAppearance }
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/jalali-dates.ts#L12)

### `JalaliPickerAppearance`

```ts
type JalaliPickerAppearance
  = | "dayOnly"
    | "dayAndTime"
    | "timeOnly"
    | "monthOnly";
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/picker-types.ts#L1)

### `JalaliTimestampsOptions`

```ts
type JalaliTimestampsOptions = {
  createdAt?: boolean
  updatedAt?: boolean
  display?: JalaliDateDisplayOptions
  overrides?: { createdAt?: Partial<TextField>, updatedAt?: Partial<TextField> }
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/date`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/date/index.ts#L37)

### `LegalIdFieldOptions`

```ts
type LegalIdFieldOptions = FieldOptions;
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/identity/index.ts#L32)

### `LtrTextFieldOptions`

```ts
type LtrTextFieldOptions = {
  name: string;
  label?: { fa: string; en: string };
  required?: boolean;
  unique?: boolean;
  monospace?: boolean;
  minLength?: number;
  maxLength?: number;
  overrides?: Partial<TextField>;
};
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/common/index.ts#L17)

### `MoneyCurrency`

```ts
type MoneyCurrency = "IRR" | "IRT" | MoneyCurrencyDefinition;
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/format-money.ts#L8)

### `MoneyCurrencyDefinition`

```ts
type MoneyCurrencyDefinition = {
  code: string
  label: string
  fractionDigits: number
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/format-money.ts#L3)

### `MoneyDisplayOptions`

```ts
type MoneyDisplayOptions = {
  locale?: string
  digits?: "persian" | "latin"
  grouping?: boolean
  showCurrency?: boolean
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/format-money.ts#L9)

### `MoneyFieldOptions`

```ts
type MoneyFieldOptions = {
  name: string
  currency: MoneyCurrency
  minMinorUnits?: number
  maxMinorUnits?: number
  allowNegative?: boolean
  display?: MoneyDisplayOptions
  displayCurrency?: "IRR" | "IRT"
  label?: { fa: string, en: string }
  required?: boolean
  overrides?: Partial<NumberField>
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/money`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/money/index.ts#L14)

### `NationalCodeFieldOptions`

```ts
type NationalCodeFieldOptions = FieldOptions;
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/identity/index.ts#L16)

### `PayloadFieldsPluginOptions`

```ts
type PayloadFieldsPluginOptions = {
  slugGenerators?: Record<string, SlugGenerator>
  generateSlugAccess?: SlugGenerationAccess
  /**
   * Gives every date of the config the Jalali input, cell and list filter: collections with their timestamps, globals and
   * shared blocks, also those of other plugins. Adds no field, column or index.
   */
  jalaliDates?: boolean | JalaliDatesOptions
};
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/plugin.ts#L12)

### `PostalCodeFieldOptions`

```ts
type PostalCodeFieldOptions = FieldOptions;
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/identity/index.ts#L48)

### `SearchKeyFieldOptions`

```ts
type SearchKeyFieldOptions = {
  name: string;
  sources: string[];
  localized?: boolean;
  /**
   * Whether the column gets an index. Default: `true`. A Postgres B-tree row holds 2,704 bytes,
   * so the save of a key over some 1,300 Persian characters can fail. Set `false` for long sources.
   */
  index?: boolean;
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/search`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/search/index.ts#L7)

### `ShebaFieldOptions`

```ts
type ShebaFieldOptions = FieldOptions;
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/bank/index.ts#L30)

### `SlugFieldOptions`

```ts
type SlugFieldOptions = {
  unique?: boolean
  name?: string
  lockName?: string
  source?: string
  generator?: string
  regenerateOnSourceChange?: SlugFollowRule
  /** Texts of the one button in the Admin: `change` opens the slug, `generate` builds it from the source. */
  labels?: { change?: { fa: string, en: string }, generate?: { fa: string, en: string } }
  overrides?: { slug?: Partial<TextField>, lock?: Partial<CheckboxField> }
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/slug`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/slug/index.ts#L9)

### `SlugFieldResult`

```ts
type SlugFieldResult = readonly [TextField, CheckboxField];
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/slug`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/slug/index.ts#L21)

### `SlugFollowRule`

```ts
type SlugFollowRule = boolean | ((storedDocument: Record<string, unknown>) => boolean);
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/slug`

Whether a locked slug follows a new source. A function is asked with the document as it was before the save. A document
without a slug builds one in any case.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/slug/format-slug.ts#L9)

### `SlugGenerationAccess`

```ts
type SlugGenerationAccess = (context: SlugGeneratorContext) => boolean | Promise<boolean>;
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/plugin.ts#L11)

### `SlugGenerator`

```ts
type SlugGenerator = (input: SlugGeneratorInput, context: SlugGeneratorContext) => Promise<string>;
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/plugin.ts#L10)

### `SlugGeneratorContext`

```ts
type SlugGeneratorContext = { req: PayloadRequest };
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/plugin.ts#L9)

### `SlugGeneratorInput`

```ts
type SlugGeneratorInput = { sourceValue: string, currentSlug?: string };
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/plugin.ts#L8)

### `SlugHookOptions`

```ts
type SlugHookOptions = {
  name: string
  lockName: string
  source: string
  regenerateOnSourceChange: SlugFollowRule
};
```

**Exported from:** `@nexload-sdk/payload-fields`, `@nexload-sdk/payload-fields/slug`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/slug/format-slug.ts#L11)

### `SortOrderFieldOptions`

```ts
type SortOrderFieldOptions = {
  name?: string;
  label?: { fa: string; en: string };
  overrides?: Partial<NumberField>;
};
```

**Exported from:** `@nexload-sdk/payload-fields`

Public type exported by @nexload-sdk/payload-fields.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-fields/src/common/index.ts#L57)

***

## Exported Factories Summary

| Function | Output | Description |
|---|---|---|
| `slugField(options)` | `[TextField, CheckboxField]` | Returns `[slug, slugLock]` fields with Unicode slugifier, collision suffixing (`-2` to `-50`, then random), and sync logic. |
| `jalaliDateField(options)` | `DateField` | Returns a Payload `date` field configured with the Jalali solar calendar Admin component and timezone stability. |
| `jalaliDateRangeField(options)` | `RowField` | Returns a paired row containing `startsAt` and `endsAt` Jalali date fields with order validation. |
| `withJalaliDates(fields, options)` | `Field[]` | Gives the existing `date` fields of a list the Jalali input, cell and list filter, at every depth. |
| `withJalaliTimestamps(fields, options)` | `Field[]` | Appends virtual read-only `createdAtJalali` and `updatedAtJalali` fields to an existing field array. |
| `moneyField(options)` | `NumberField` | Returns an integer `number` field configured with formatted currency Admin component and cell. |
| `iranMobileField(options)` | `TextField` | Returns a `text` field validating Iranian mobile numbers (`09XXXXXXXXX` or `+989...`). |
| `iranLandlineField(options)` | `TextField` | Returns a `text` field validating Iranian landlines with province area codes. |
| `nationalCodeField(options)` | `TextField` | Returns a `text` field with Iranian national code checksum validation. |
| `legalIdField(options)` | `TextField` | Returns a `text` field with Iranian legal entity ID checksum validation. |
| `postalCodeField(options)` | `TextField` | Returns a `text` field validating 10-digit Iranian postal codes. |
| `bankCardField(options)` | `TextField` | Returns a `text` field with 16-digit bank card Luhn checksum validation. |
| `shebaField(options)` | `TextField` | Returns a `text` field with Iranian IBAN (Sheba) ISO 7064 checksum validation. |
| `ltrTextField(options)` | `TextField` | Returns a `text` field with forced LTR direction and optional monospace styling. |
| `sortOrderField(options)` | `NumberField` | Returns an indexed non-negative integer `number` field in the sidebar for sorting. |
| `iranAddressField(options)` | `GroupField` | Returns a `group` field containing province (31 Iranian provinces), city, line, postal code, and optional recipient. |
| `searchKeyField(options)` | `TextField` | Returns a hidden, read-only `text` field with the search key of its `sources`. `index: false` leaves out the B-tree index. |
| `payloadFieldsPlugin(options)` | `Plugin` | Registers server slug generator endpoints and the `beforeOperation` hook that reads money text. `jalaliDates` gives every date of the config the Jalali components. |

***

## Schema Adapter (`@nexload-sdk/payload-fields/schema`)

`schemaFields` wraps field factories into `field.native(...)` definitions for `@nexload-sdk/payload-schema`:

| Method | Target Factory | Zod Schema |
|---|---|---|
| `schemaFields.iranMobile(options)` | `iranMobileField` | `iranMobileSchema` from `@nexload-sdk/persian/zod` |
| `schemaFields.iranLandline(options)` | `iranLandlineField` | `iranLandlineSchema` from `@nexload-sdk/persian/zod` |
| `schemaFields.nationalCode(options)` | `nationalCodeField` | `nationalCodeSchema` from `@nexload-sdk/persian/zod` |
| `schemaFields.legalId(options)` | `legalIdField` | `legalIdSchema` from `@nexload-sdk/persian/zod` |
| `schemaFields.postalCode(options)` | `postalCodeField` | `postalCodeSchema` from `@nexload-sdk/persian/zod` |
| `schemaFields.bankCard(options)` | `bankCardField` | `cardNumberSchema` from `@nexload-sdk/persian/zod` |
| `schemaFields.sheba(options)` | `shebaField` | `shebaSchema` from `@nexload-sdk/persian/zod` |
| `schemaFields.ltrText(options)` | `ltrTextField` | `z.string()` with optional min/max lengths in UTF-16 units, as in Payload |
| `schemaFields.sortOrder(options)` | `sortOrderField` | `z.number().int().nonnegative()` |
| `schemaFields.money(options)` | `moneyField` | `z.number().int().safe()` (non-negative by default) |
| `schemaFields.jalaliDate(options)` | `jalaliDateField` | `z.iso.datetime({ offset: true })` |
| `schemaFields.slug(options)` | `slugField` | `{ slug: z.string(), slugLock: z.boolean() }` |

> Note: `iranAddressField` and `jalaliDateRangeField` are not included in `./schema`.

***

## Compatibility Helpers

| Helper | Type | Description |
|---|---|---|
| `formatSlug` | `(value: string) => string` | Canonical slugifier alias of `slugify` from `@nexload-sdk/persian/text`. |
| `formatJalaliDate` | `(value, options) => string \| null` | Formats an ISO datetime or Date into a Jalali string. |
| `toStoredJalaliInstant` | `(picked, appearance, timeZone?) => string` | Converts picked Jalali components to an ISO instant (noon for date-only modes). |
| `formatMoney` | `(value, currency, display?) => string \| null` | Formats integer minor units into currency strings. |
| `parseMoneyToMinorUnits` | `(input, currency) => number` | Reads major-unit text into safe integer minor units. Throws a `TypeError` for text that is not exactly one amount, such as `125,5`. |
| `UNREADABLE_ENTRY` | `string` | The word that the form holds in place of a date or an amount that nobody can read. The server refuses it. |
| `IRR` | `MoneyCurrencyDefinition` | Iranian Rial currency definition. |
| `IRT` | `MoneyCurrencyDefinition` | Iranian Toman currency definition. |
| `resolveCurrency` | `(currency: MoneyCurrency) => MoneyCurrencyDefinition` | Resolves string or object currency to canonical definition. |

***

## Runtime Compatibility Matrix

| Runtime / Engine | Version Requirement | Verification Status |
|---|---|---|
| **Node.js** | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` | Tested on Node 22 and 24 |
| **Payload CMS** (`payload`) | `>=3.95.0 <4.0.0` | Tested on 3.95.0 and 3.97.0 |
| **`@payloadcms/ui`** | `>=3.95.0 <4.0.0` | The version of `payload` |
| **`react`** and **`react-dom`** | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | The range that Payload accepts |
| **`@nexload-sdk/payload-schema`** | `^4.0.0` | Optional, for `./schema` |
| **`zod`** | `>=4.6.0 <5.0.0` | Optional, for `./schema` |
| **Module Format** | ESM only | Server and Admin Import Map safe |
| **Side Effects** | `["*.css"]` | Tree-shakeable; only the calendar style of the Admin has side effects |
