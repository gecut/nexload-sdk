# Picker modes

| Mode | Calendar on demand | Time in the text input | Current normalization |
|---|---:|---:|---|
| `dayOnly` | yes | no | noon of the day, in the field's timezone |
| `monthOnly` | yes | no | noon of the first day of the Jalali month, in the field's timezone |
| `dayAndTime` | yes | yes | chosen or typed day and time, in the field's timezone |
| `timeOnly` | no | yes | typed time on the last readable day, or on the current day when empty |

## Calendar

The calendar comes from `@daypicker/persian` 10 with `react-day-picker` 10, both dependencies of this package. A Persian calendar of your own needs both in your project.

- The calendar is closed at first. A click on the input or `ArrowDown` opens it; focus alone does not. The focus stays in the input.
- The side is chosen at each opening, before the first paint: below the input when the calendar fits there in the window, above only when it fits there completely, otherwise below. The room above ends at the top of the window or of a scroll box around the field (every ancestor whose `overflow-y` is not `visible`, for example the sidebar of a document), whichever is lower. `data-side` (`below` or `above`) on `jalali-date-field__calendar` names it, for example for the space between input and calendar. The side stays until the calendar closes. A bar fixed to the top of the window counts as free room. When the calendar fits on neither side, its last rows are below the window; above, the month and the arrows could be out of reach. In such a low window the focus on the input after a choice can scroll the page, when the input was scrolled out of sight before.
- The page does not move when the calendar opens, and the calendar never covers the input. Keep it so: whatever moves the page can put another day or button under the pointer between two clicks. For the same reason every month has six rows (`fixedWeeks`); above the input a longer month would move the arrows.
- The calendar touches the input. When the hand moves over that edge during a double click, the calendar ignores the next clicks of the click that opened it (`event.detail`): they choose nothing, and the focus stays in the input. Every new click, a key and assistive technology choose a day at once.
- A chosen day sets the value, closes the calendar and returns the focus to the input. After a choice with a finger the focus goes to `jalali-date-field__control` instead, so a phone does not open its keyboard again; the pointer of the choice decides, not the device. `Escape` also returns the focus, and neither a drawer around the form nor its focus trap hears it: while the calendar is open, the field listens on `window` in the capture phase. A click or the focus outside closes it.
- The choice closes the calendar, so after a choice by mouse the further clicks of the same series (`event.detail` above 1, `mousedown` and `click`) are stopped on `window` in the capture phase; otherwise a double click on a day would press what lay under the calendar. The next series, which starts at 1, ends this and arrives as usual. After a key, a touch or assistive technology nothing is stopped.
- An open calendar shows the month of the last readable date and follows it while somebody types. The arrows and the dropdowns count until the date changes or the calendar opens again.
- A second click on the chosen day keeps the date. Only the clear button or an empty input gives `null`.
- The last month is Esfand of the current Jalali year plus `calendarYearsAhead` (default `0`, a non-negative integer). The browser computes it, so it stays right after Nowruz. A later stored date widens the range to its month. The option limits the calendar only, never typed dates.
- `min` and `max` limit both. The calendar begins and ends with their months and disables the days outside; with `monthOnly` it offers whole months. A stored date outside stays reachable.
- The calendar floats over the content around the input. Set the CSS variable `--jalali-date-calendar-position: static` where a container cuts it off; it then always stands below the input (`data-side="below"`) and pushes the content down.
- While the form loads or saves, the input stays and is read-only, the calendar does not open, and the clear button is disabled.

A field that the config (`admin.readOnly`) or the permissions lock has no input, calendar or clear button. The field shows the formatted date as text, or `—` when it is empty.

CSS classes: `jalali-date-field__control` (relative box around input and calendar), `jalali-date-field__input`, `jalali-date-field__calendar`, `jalali-date-field__text` (read-only), `jalali-date-field__clear`, `jalali-date-field__error`. The filter has `jalali-date-filter` and `jalali-date-filter__error`. The calendar style lies in `@layer payload-default`, so a style of the host wins. The input has the direction of the page. `className`, `style`, `width` and `placeholder` of `overrides.admin` work; without a placeholder the input shows an example such as `۱۴۰۵/۰۱/۳۱`.

## Day only

The stored value is noon of the day in the timezone of the field, so the day stays the same in every browser. Storage remains ISO.

## Month only

The month comes from the Jalali parts of the day. Native `Date.setDate(1)` selects the first Gregorian day and is incorrect.

Regression anchor: Jalali `1403-02-15` must normalize to `1403-02-01` at noon in the timezone of the field. Add Nowruz and leap-boundary cases when changing calendar math.

The current UI still renders a single-day calendar and normalizes any chosen day afterward; it is not a dedicated month picker.

## Day and time

One text input (`yyyy/MM/dd HH:mm`) and the calendar. Choosing a day keeps the time of the last readable value, also while the input holds a half-typed text.

## Time only

There is no calendar. The input takes `HH:mm`, and the day comes from the last readable value. An empty field takes the current day in the field's timezone.

## Unreadable text

A text that the field cannot read (`1404/07`, `11:`, an impossible date) puts `UNREADABLE_ENTRY` (`"ناخوانا"`, exported from the package root) into the form state. The typed text stays visible, and the server refuses the save with `date.invalid`. Clearing the input gives `null`. One `role="alert"` message stands between the label and the input. While the text can still become a date, it waits until the focus has left the whole field (input, calendar, clear button) and the press has ended; so a pressed day or button stays under the pointer. Any other character, and a refused save, brings it at once.

A Gregorian date is unreadable too: the input accepts the years 1200 to 1599.

The **last readable value** is the newest value that was not `UNREADABLE_ENTRY`. It supplies the day, the time and the calendar selection until the text can be read again. Payload unmounts the field of a hidden tab, and mounts a moved array row again; after the remount the input shows `ui.unreadable` in the language of the Admin, the form state still holds `UNREADABLE_ENTRY`, and `initialValue` of `useField` is the last readable value.

Payload skips validation on a draft save (unless `versions.drafts.validate` is `true`) and for a field whose own or parent condition fails. The `beforeValidate` hook of the field therefore refuses an unreadable date itself, with Payload's `ValidationError` (400, full path such as `rows.1.day`). With `locale: "all"` a localized field holds an object such as `{ fa, en }`; the hook then converts and checks the value of each locale. It stops at the first unreadable field, so an answer names one at a time. In a collection that also has a localized number or money field, Payload 3.90 and later refuses every update with `locale: "all"`: write one locale at a time there. An empty string is stored as `null`.
