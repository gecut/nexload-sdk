# Picker modes

| Mode | Calendar on demand | Time in the text input | Current normalization |
|---|---:|---:|---|
| `dayOnly` | yes | no | selected local day at exact noon |
| `monthOnly` | yes | no | Jalali first day of selected month at exact noon |
| `dayAndTime` | yes | yes | chosen or typed day and time, in the field's timezone |
| `timeOnly` | no | yes | typed time on the last readable day, or on the current day when empty |

## Calendar

- The calendar is closed at first. A click on the input or `ArrowDown` opens it; focus alone does not. When it opens outside the visible area, the page or the drawer scrolls just far enough to show it; the focus stays in the input. After `ArrowDown` it scrolls at once. After a click it scrolls 500 ms later, counted from the last click on the input, and not at all when the calendar closes before: otherwise the next click of a double or triple click would land on whatever the scroll brings under the pointer, for example the clear button of the next field. A calendar can still come under the pointer, so it ignores the next clicks of the double or triple click that opened it (`event.detail`): they choose nothing, and the focus stays in the input. Every new click, a key and assistive technology choose a day at once.
- A chosen day sets the value, closes the calendar and returns the focus to the input. After a choice with a finger the focus goes to `jalali-date-field__control` instead, so a phone does not open its keyboard again; the pointer of the choice decides, not the device. `Escape` also returns the focus, and neither a drawer around the form nor its focus trap hears it: while the calendar is open, the field listens on `window` in the capture phase. A click or the focus outside closes it.
- An open calendar shows the month of the last readable date and follows it while somebody types. The arrows and the dropdowns count until the date changes or the calendar opens again.
- A second click on the chosen day keeps the date. Only the clear button or an empty input gives `null`.
- The last month is Esfand of the current Jalali year plus `calendarYearsAhead` (default `0`, a non-negative integer). The browser computes it, so it stays right after Nowruz. A later stored date widens the range to its month. The option limits the calendar only: typed dates and `max` are separate.
- The calendar floats over the content below. Set the CSS variable `--jalali-date-calendar-position: static` where a container cuts it off; it then pushes the content down.
- While the form loads or saves, the input stays and is read-only, and the calendar does not open.

With the `readOnly` prop there is no input, calendar or clear button. The field shows the formatted date as text, or `—` when it is empty.

CSS classes: `jalali-date-field__control` (relative box around input and calendar), `jalali-date-field__input`, `jalali-date-field__calendar`, `jalali-date-field__text` (read-only), `jalali-date-field__clear`.

## Day only

The pure canonicalizer copies the selected date and sets local time to 12:00:00.000. Noon reduces, but does not eliminate, timezone ambiguity; storage remains ISO.

## Month only

Use `getDateLib().startOfMonth(date)` from `react-day-picker/persian`, then set local noon. Native `Date.setDate(1)` selects the first Gregorian day and is incorrect.

Regression anchor: Jalali `1403-02-15` must normalize to `1403-02-01` at exact local noon. Add Nowruz and leap-boundary cases when changing calendar math.

The current UI still renders a single-day calendar and normalizes any chosen day afterward; it is not a dedicated month picker.

## Day and time

One text input (`yyyy/MM/dd HH:mm`) and the calendar. Choosing a day keeps the time of the last readable value, also while the input holds a half-typed text.

## Time only

There is no calendar. The input takes `HH:mm`, and the day comes from the last readable value. An empty field takes the current day in the field's timezone.

## Unreadable text

A text that the field cannot read (`1404/07`, `11:`, an impossible date) puts `UNREADABLE_ENTRY` (`"ناخوانا"`, exported from the package root) into the form state. The typed text stays visible with one `role="alert"` message, and the server refuses the save with `date.invalid`. Clearing the input gives `null`.

The **last readable value** is the newest value that was not `UNREADABLE_ENTRY`. It supplies the day, the time and the calendar selection until the text can be read again. Payload unmounts the field of a hidden tab, and mounts a moved array row again; after the remount the input shows `ui.unreadable` in the language of the Admin, the form state still holds `UNREADABLE_ENTRY`, and `initialValue` of `useField` is the last readable value.

Payload skips validation on a draft save (unless `versions.drafts.validate` is `true`) and for a field whose own or parent condition fails. The `beforeValidate` hook of the field therefore refuses an unreadable date itself, with Payload's `ValidationError` (400, full path such as `rows.1.day`). With `locale: "all"` a localized field holds an object such as `{ fa, en }`; the hook then converts and checks the value of each locale. It stops at the first unreadable field, so an answer names one at a time. An empty string is stored as `null`.
