# Minor-unit contract

## Boundary

`moneyField` returns a Payload `number` field. Its value is always an integer count of the smallest configured currency unit at persistence and every server boundary:

- database and Payload document values;
- REST, GraphQL, and Local API;
- hooks and validation;
- fixtures, jobs, and integrations.

The Admin input and `parseMoneyToMinorUnits(string, currency)` read text in major units. Never infer or auto-convert a numeric API value. The parser takes a string only. Double scaling occurs when a consumer first turns an already-minor number into text and then uses the parser.

Text in an API request is a number of minor units, and only `payloadFieldsPlugin()` can read it: Payload runs `parseFloat()` on number fields before the hooks of a field. Without the plugin `"125,000"` is stored as `125`. The plugin works in collections and globals, in groups, tabs, rows, arrays and blocks. Two places stay unsafe:

- a row of a `blocks` field without `blockType`: it is read only when every block that has the name uses it as an amount;
- money in the blocks of a rich text: send numbers there.

## Scaling

For fraction digits `d`:

```text
minor = exact major digits * 10^d
major display = minor / 10^d
```

Parsing pads a shorter fraction and rejects a longer fraction. It never rounds. Result must be a JavaScript safe integer.

Built-in `IRR` and `IRT` both use zero fraction digits. Their storage scale factor is 1, but the contract still rejects decimal values and changes older decimal-capable APIs to integer-only.

## Input syntax

| Text | `parseMoneyToMinorUnits(text, "IRT")` | Through the API with the plugin |
| --- | --- | --- |
| `125,000`, `125 000`, `۱۲۵٬۰۰۰`, `۱۲۵،۰۰۰` | `125000` | `125000` |
| `-5`, `−۵` (U+2212), also after an invisible mark | `-5` | `-5`, with `allowNegative` |
| `125,000.00` | `RangeError`, too many decimals for `IRT` | `125000` |
| `1,250.50` | `RangeError` | `1250.5`, which the validation refuses |
| `125,5`, `1,2,3`, `12,34`, `1234,567` | `TypeError` | refused |
| `125,000 تومان`, `125هزار`, `125_000`, `1e5`, `+125`, `(125)`, `.5`, `12.` | `TypeError` | refused |
| empty or only spaces | `TypeError` | `null` |

Pass the raw text. Code that strips separators first brings back the wrong amounts: `125,5` becomes `1255`.

`parseMoneyToMinorUnits` is a syntax and precision helper. It does not know `allowNegative`, min or max of a field.

## Unreadable Admin input

When the Admin input cannot parse the typed text, it puts `UNREADABLE_ENTRY` (`"ناخوانا"`, exported from the package root) into the form state, never the text itself. Payload runs `parseFloat()` on a number field before validation, so `125هزار` would be stored as `125`. The word holds no digit, so the server refuses it with `money.integer` and names the field. The typed text stays visible in the input. An empty input is `null`.

The field shows `money.unreadable` in one `role="alert"` between the label and the input. While the text can still become an amount (digits, separators, a minus), the message waits until the focus has left the field and the press has ended, so nothing moves under the pointer. Any other character brings it at once. The input gets `aria-invalid`, the field gets the class `error`, and `FieldError` stays silent, so there is one message.

A digit typed into `1,000` moves the separators of the field out of place, and the field still reads it. The same is true when somebody deletes or types over digits: `000` in `125,000` replaced by `5` is `1255`, and the blur shows `1,255`. A separator that the person typed or pasted counts as it stands: `125,5` is unreadable. When the text has the form of the field again, for example after an undo, its separators are the own ones again.

The Admin input and the list cell put the invisible mark U+200E in front of the minus of Latin digits, as the Persian text has it, so the minus stays in front in an RTL panel. `formatMoney` does not add it to Latin text.

Payload skips validation on a draft save (unless `versions.drafts.validate` is `true`) and for a field whose own or parent condition fails. The `beforeValidate` hook of the field therefore refuses `NaN` and infinite numbers itself, with Payload's `ValidationError` (400, full path such as `rows.1.price`). With `locale: "all"` a localized field holds an object such as `{ fa, en }`; the hook then checks the value of each locale. It stops at the first such field. Other rules (integer, bounds, sign) still depend on validation, so a draft can hold `1.5`. The answer of a refused save names one unreadable field at a time.

Payload 3.90 and later itself refuses every update with `locale: "all"` in a collection that has a localized number field, also for readable amounts, for an untouched field and for a document without an amount. Write one locale at a time.

A `NaN` that an older version stored does not block a save that leaves it as it is. The hook compares with `previousValue`, because Payload copies a stored group, array or duplicated document into the data of a save that does not touch it. So an unreadable text over a stored `NaN` is not refused either; the `NaN` stays. The Admin field shows such a number, and every number that is not a safe integer or gets too large in `displayCurrency`, as the word plus `money.unreadable`. It does not change the value on mount; the next save from the Admin sends `null` for `NaN`, because JSON has no `NaN`.

## No floating storage

Do not store floats and compensate with rounding later. Integer minor units make equality, bounds, and serialization deterministic within safe range.
