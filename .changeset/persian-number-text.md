---
"@nexload-sdk/persian": major
---

Read number text strictly, in one pass. `parseNumber`, `parseMoney` and `formatNumber` refuse text with misplaced separators instead of reading it as another number.

| Call | Before | After |
| --- | --- | --- |
| `parseNumber("125,5")` | `1255` | `null` |
| `parseNumber("1,2,3")` | `123` | `null` |
| `parseNumber("12,34")` | `1234` | `null` |
| `parseNumber("0,125")` | `125` | `null` |
| `parseNumber("1  234")`, two spaces | `1234` | `null` |
| `parseNumber("125\n300")`, a line break or a tab | `125300` | `null` |
| `parseNumber("1,")` | `1` | `null` |
| `parseMoney(text, unit)` with one of these texts | an amount | `null` |
| `formatNumber("125,5")` | `۱٬۲۵۵` | throws `RangeError`, as for all text that is not a number |
| `parseNumber("۱۲۵،۰۰۰")`, Persian comma | `null` | `125000` |
| `parseNumber("−5")`, U+2212 or U+2013 | `null` | `-5` |

Group separators are `٬`, `,`, `،` or one space character. The first group has one to three digits and does not start with `0`; each later group has exactly three. The decimal point is `.` or `٫` with a digit on both sides. Invisible marks are ignored. The time now grows linearly with the length of the text.

What to do:

- Pass the raw text. Remove code that strips commas or spaces before the call: it brings the wrong amounts back.
- An input that parses on each key now gets `null` while somebody types `125,000`. Keep the raw text in the input and treat `null` as "not finished": show the error when the field loses focus or the person submits, and block the save while the text gives `null`. Never save the last good value in its place: for `125,5` that is 125.
- Look for text with a decimal comma, for example in files that you import. It was read as a number ten or more times too large, and is `null` now.
