---
"@nexload-sdk/payload-fields": major
---

Read date text and bounds in the time zone of the field, and tell Jalali text from Gregorian text. The time zone of the server no longer counts. With `timeZone: "Asia/Tehran"`:

| | Before | After |
| --- | --- | --- |
| `"1404-07-02"` | a Gregorian date in the year 1404 | 2 Mehr 1404 |
| `"2025/09/24"`, also typed in the Admin | a Jalali date in the year 2025 | refused |
| `"2025-09-24"` typed in the Admin | a Jalali date in the year 2025 | refused |
| `"2025-09-24T10:00"` | 10:00 on the clock of the server | 10:00 in Tehran |
| `"2025-09-24"` with `dayOnly` or `monthOnly` | midnight in UTC | noon in Tehran, of that day or of the first of its Jalali month |
| `"2025-09-24"` with `dayAndTime` | midnight in UTC | midnight in Tehran |
| `"1404/07/02 25:00"` with `dayOnly` | the wrong time is ignored | refused |
| `max: "2025-09-24"` with `dayOnly` | refuses that day | allows that day |
| `max: "1404/07/02"` or `"1404-07-02"` | a Gregorian bound, which refuses every date of today | a Jalali bound |
| `max: "2025/09/24"` or `"1404-07-02 10:00"` | a Gregorian bound | throws `Invalid Jalali date bounds.` when the module loads |

What to do:

- Write a Gregorian date with dashes, and a Jalali date with a time with slashes.
- Remove a day that you added to `max`, because the last day was refused:

  ```ts
  jalaliDateField({ name: "day", max: "2025-09-25" }); // before: 24 September was the last day
  jalaliDateField({ name: "day", max: "2025-09-24" }); // after, or max: "1404/07/02"
  ```

- Check clients that send text without `Z` or an offset. An instant with one of them is stored as before.
- Look for stored dates in the Gregorian years 1200 to 1599. They came from Jalali text with dashes.

The calendar of the Admin now offers no day outside `min` and `max`.
