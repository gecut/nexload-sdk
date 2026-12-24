# Picker modes

| Mode | Calendar | Time controls | Current normalization |
|---|---:|---:|---|
| `dayOnly` | yes | no | selected local day at exact noon |
| `monthOnly` | yes | no | Jalali first day of selected month at exact noon |
| `dayAndTime` | yes | yes | chosen or typed day and time, in the field's timezone |
| `timeOnly` | no | yes | typed time on the last readable day, or on the current day when empty |

## Day only

The pure canonicalizer copies the selected date and sets local time to 12:00:00.000. Noon reduces, but does not eliminate, timezone ambiguity; storage remains ISO.

## Month only

Use `getDateLib().startOfMonth(date)` from `react-day-picker/persian`, then set local noon. Native `Date.setDate(1)` selects the first Gregorian day and is incorrect.

Regression anchor: Jalali `1403-02-15` must normalize to `1403-02-01` at exact local noon. Add Nowruz and leap-boundary cases when changing calendar math.

The current UI still renders a single-day calendar and normalizes any chosen day afterward; it is not a dedicated month picker.

## Day and time

The calendar and one text input (`yyyy/MM/dd HH:mm`) are visible. Choosing a day keeps the time of the last readable value, also while the input holds a half-typed text.

## Time only

The calendar is hidden. The input takes `HH:mm`, and the day comes from the last readable value. An empty field takes the current day in the field's timezone.

## Unreadable text

A text that the field cannot read (`1404/07`, `11:`, an impossible date) puts `UNREADABLE_ENTRY` (`"ناخوانا"`, exported from the package root) into the form state. The typed text stays visible with one `role="alert"` message, and the server refuses the save with `date.invalid`. Clearing the input gives `null`.

The **last readable value** is the newest value that was not `UNREADABLE_ENTRY`. It supplies the day, the time and the calendar selection until the text can be read again. Payload unmounts the field of a hidden tab; after the remount the input shows the word itself and `initialValue` of `useField` is the last readable value.

Payload skips validation on a draft save unless `versions.drafts.validate` is `true`. Without it an unreadable date ends in a server error.
