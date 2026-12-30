---
"@nexload-sdk/persian": major
---

Accept date text only in ISO form. Before, other text went to the parser of the JavaScript engine, which made a date from almost anything.

| Call | Before | After |
| --- | --- | --- |
| `toValidDate("5")` | a day in 2001 | `null` |
| `formatJalali("1404/07/02")` | a day in the Jalali year 783 | `null` |
| `toValidDate("Wed, 24 Sep 2025 10:30:05 GMT")` | that instant | `null` |
| `formatRelativeTime("5")` | a date | `null` |
| `toJalali`, `startOfJalaliMonth`, `endOfJalaliMonth`, `startOfJalaliYear`, `endOfJalaliYear` with such text | a result | throws `RangeError` |

ISO form is `2024-03-20`, or with `T` or a space, `HH:mm`, optional seconds with a fraction, and an optional `Z` or offset. `Date` objects and epoch milliseconds work as before.

What to do:

```ts
// before
formatJalali("1404/07/02");
formatJalali("Wed, 24 Sep 2025 10:30:05 GMT");
// after
formatJalali(parseJalaliDate("1404/07/02"));
formatJalali(new Date("Wed, 24 Sep 2025 10:30:05 GMT"));
```
