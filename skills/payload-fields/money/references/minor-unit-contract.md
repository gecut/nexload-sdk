# Minor-unit contract

## Boundary

`moneyField` returns a Payload `number` field. Its value is always an integer count of the smallest configured currency unit at persistence and every server boundary:

- database and Payload document values;
- REST, GraphQL, and Local API;
- hooks and validation;
- fixtures, jobs, and integrations.

Only the Admin input and explicit `parseMoneyToMinorUnits(string, currency)` accept major-unit text. Never infer or auto-convert a numeric API value. The parser's runtime boundary is a string and calls `.trim()`; passing a number directly throws rather than rescaling it. Double scaling occurs only when a consumer first coerces an already-minor number to text and then misuses the parser.

## Scaling

For fraction digits `d`:

```text
minor = exact major digits * 10^d
major display = minor / 10^d
```

Parsing pads a shorter fraction and rejects a longer fraction. It never rounds. Result must be a JavaScript safe integer.

Built-in `IRR` and `IRT` both use zero fraction digits. Their storage scale factor is 1, but the contract still rejects decimal values and changes older decimal-capable APIs to integer-only.

## Input syntax

Parser behavior:

- trims surrounding whitespace;
- converts Persian and Arabic digits to Latin;
- removes `٬`, comma, and whitespace grouping;
- converts Arabic decimal `٫` to dot;
- accepts an optional leading minus;
- rejects plus, currency text, parentheses, leading-dot `.5`, trailing-dot `12.`, unsupported precision, and unsafe range.

`parseMoneyToMinorUnits` is a syntax/precision helper. It does not know field `allowNegative`, min, or max policy.

## Unreadable Admin input

When the Admin input cannot parse the typed text, it puts `UNREADABLE_ENTRY` (`"ناخوانا"`, exported from the package root) into the form state, never the text itself. Payload runs `parseFloat()` on a number field before validation, so `125هزار` would be stored as `125`. The word holds no digit, so the server refuses it with `money.integer` and names the field. The typed text stays visible in the input. An empty input is `null`.

The field shows `money.unreadable` in one `role="alert"` as soon as the text cannot be read, not only after a refused save. The input gets `aria-invalid`, the field gets the class `error`, and `FieldError` stays silent, so there is one message. No beginning of `125000`, `۱۲۵٬۰۰۰` or `125,000` is unreadable, so nothing flashes for them. A lone minus and an amount that ends with a decimal point show the message until the next digit.

Payload skips validation on a draft save (unless `versions.drafts.validate` is `true`) and for a field whose own or parent condition fails. The `beforeValidate` hook of the field therefore refuses `NaN` and infinite numbers itself, with Payload's `ValidationError` (400, full path such as `rows.1.price`). With `locale: "all"` a localized field holds an object such as `{ fa, en }`; the hook then checks the value of each locale. It stops at the first such field. Other rules (integer, bounds, sign) still depend on validation, so a draft can hold `1.5`.

Payload 3.90 and later itself refuses every update with `locale: "all"` in a collection that has a localized number field, also for readable amounts, for an untouched field and for a document without an amount. Write one locale at a time.

A `NaN` that an older version stored does not block a save that leaves it as it is. The hook compares with `previousValue`, because Payload copies a stored group, array or duplicated document into the data of a save that does not touch it. So an unreadable text over a stored `NaN` is not refused either; the `NaN` stays. The Admin field shows such a number, and every number that is not a safe integer or gets too large in `displayCurrency`, as the word plus `money.unreadable`. It does not change the value on mount; the next save from the Admin sends `null` for `NaN`, because JSON has no `NaN`.

## No floating storage

Do not store floats and compensate with rounding later. Integer minor units make equality, bounds, and serialization deterministic within safe range.
