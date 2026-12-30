---
"@nexload-sdk/persian": major
---

Accept date text only in full ISO form. Before, other text went to the parser of the JavaScript engine, which made a date from almost anything.

| Call | Before | After |
| --- | --- | --- |
| `toValidDate("5")` | a day in 2001 | `null` |
| `formatJalali("1404/07/02")` | a day in the Jalali year 783 | `null` |
| `toValidDate("Wed, 24 Sep 2025 10:30:05 GMT")` | that instant | `null` |
| `toValidDate` of `"2024-03"`, `"2024"`, `"2024-3-20"` or `"2024/03/20"` | a date | `null` |
| `toValidDate(" 2024-03-20")`, a space before the date | a date | `null` |
| `formatRelativeTime("5")` | a date | `null` |
| `toJalali`, `startOfJalaliMonth`, `endOfJalaliMonth`, `startOfJalaliYear`, `endOfJalaliYear` with such text | a result | throws `RangeError` |

Full ISO form is `2024-03-20`, or this date with `T` or a space, `HH:mm`, optional seconds with a fraction, and an optional `Z` or offset. The month and the day have two digits, and no space stands around the text. `Date` objects and epoch milliseconds work as before.

`parseJalaliDate` and `jalaliDateSchema` now ignore invisible marks such as U+200E and U+200F, which a copy from right-to-left text can hold. Before, `parseJalaliDate("\u200e1404/07/02")` was `null`.

What to do:

- Trim text that can have outer spaces. Number text still accepts them, date text does not.
- Complete a short form such as `2024-03` yourself.
- Parse any other form and pass a `Date`:

```ts
// before
formatJalali("1404/07/02");
formatJalali("Wed, 24 Sep 2025 10:30:05 GMT");
// after
formatJalali(parseJalaliDate("1404/07/02"));
formatJalali(new Date("Wed, 24 Sep 2025 10:30:05 GMT"));
```
