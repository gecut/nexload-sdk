---
"@nexload-sdk/persian": major
---

Write negative Persian numbers so that they stay readable in right-to-left text, and never throw on a display overflow.

| Call | Before | After |
| --- | --- | --- |
| `formatNumber(-5)` | `-۵` | U+200E, U+2212 and `۵` |
| `formatMoney(money(-5, "IRT"))` | `-۵ تومان` | U+200E, U+2212 and `۵ تومان` |
| `formatNumber(-0.4, { fractionDigits: 0 })` | `-۰` | `۰` |
| `formatNumber(-0.4, { fractionDigits: 0, digits: "latin" })` | `-0` | `0` |
| `formatNumber(-0.001, { fractionDigits: 2, digits: "latin" })` | `-0.00` | `0.00` |
| `formatNumber(-5, { digits: "latin" })` | `-5` | `-5`, no change |
| `formatMoney` when the amount in `displayUnit` is beyond the safe integers | throws `RangeError` | `null` |
| `formatMoney` with an unknown `displayUnit` | throws `RangeError` | `null` |

Latin output changes only for a negative number that is shown as zero: it has no sign now.

What to do:

- Update snapshots and tests that hold a negative Persian number.
- Text that a machine reads, such as a file, a URL or an API field, needs `digits: "latin"`. `parseNumber` and `parseMoney` read the new sign back.
- `formatMoney` with `rounding: "error"` still throws for an amount that does not divide, and `convertMoney` still throws on an overflow.
