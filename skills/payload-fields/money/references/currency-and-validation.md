# Currency and validation

## Currency definitions

Use `"IRR"`, `"IRT"`, or a custom `{ code, label, fractionDigits }`. Custom code/label must be nonblank and fraction digits an integer from 0 through 20. Resolved metadata is passed to Admin and stored in `custom.nexload.money`.

Changing fraction digits or currency on an existing field changes value interpretation and requires migration.

## Field validation order

Built-in validation runs before `overrides.validate`:

1. null/undefined/empty is true unless Payload passes required;
2. value must be a safe integer number;
3. negative is rejected unless allowed;
4. min/max minor-unit bounds are enforced;
5. consumer validation runs only after package invariants pass.

Consumer validators cannot accept structurally invalid or out-of-policy values. Test this order when composing rules.

Bounds must be safe integers and min <= max. Semantic bounds drive package validation but are not automatically copied into Payload native `min`/`max`; avoid conflicting override bounds.

## Formatting

`formatMoney(null | undefined)` returns null. Other values must be safe integers. Formatting divides by currency scale, uses grouping by default, enforces exact fraction digits, and appends the currency label unless `showCurrency` is false.

The default locale of `moneyField` is `fa-IR`. `digits: "latin"` without a `locale` gives Latin digits. An explicit locale brings its own digits and wins, so set only one of the two.

`formatMoney` keeps its last 50 number formats, so a cell does not build one for each row.

## Admin behavior

- The input shows major units without the currency; the label of the currency follows as `money-field__currency`. The text is there in the first render, on the server too.
- The cursor stays while somebody types. When the focus leaves the input, the digits are grouped.
- A readable text becomes a minor-unit integer at once, a blank one `null`, and any other `UNREADABLE_ENTRY`.
- An amount that the config (`overrides.admin.readOnly`) or the permissions lock is text, `money-field__text`. While a form loads or saves, the input stays and is read-only.
- An `IRR` field with `displayCurrency: "IRT"` shows and reads one decimal when the rials need it. The list cell rounds.
- A locale whose numbers cannot be read back, such as `de-DE`, falls back to plain Persian or Latin digits in the input. The cell keeps the locale.
- `className`, `style`, `width` and `placeholder` of `overrides.admin` work as in Payload's own fields.

Keep the package-owned Admin component path and do not parse again in hooks.
