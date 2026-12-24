# UI test matrix

## Field state

- valid initial ISO hydrates selected state and formatted Jalali text;
- external value update refreshes selection;
- null/invalid value renders safely without NaN controls;
- an unreadable text sends `UNREADABLE_ENTRY`, stays visible, and shows one alert while `FieldError` stays silent;
- after a remount with `UNREADABLE_ENTRY` the day and time come from `initialValue`;
- after that remount the input shows a word of the Admin's language, and the form state keeps `UNREADABLE_ENTRY`;
- the clear button names the field and gives the focus back to the input without opening the calendar;
- `admin.readOnly` of the config locks the field like the `readOnly` prop;
- the clear button calls `setValue(null)`; a second click on the chosen day does not clear;
- `readOnly` shows text (or `—`) without input, calendar and clear button;
- `disabled` from `useField` (loading, saving) keeps the input as read-only and does not open the calendar;
- label targets a real input; with `readOnly` its target is the text.

## Calendar

- closed at first; a click and `ArrowDown` open it, and `aria-expanded` follows;
- opening it at the lower edge scrolls it into view, in a page and in a drawer: at once after `ArrowDown`, 500 ms after the last click on the input, and not when it closes before; nothing moves when it is visible already or shows another month;
- every click of a double or slow triple click on an input at the lower edge reaches the input, also when it is wider than the calendar and a button stands below;
- the clicks that go on from the one that opened the calendar neither choose a day under the pointer nor move the focus there; a new click, a click with `detail` 0 and Enter choose a day at once;
- a chosen day sets the value, closes it and returns the focus;
- after a choice by touch the focus is on the control and not in the input; after a mouse, a pen or a key it is in the input, also on a device with a touch screen;
- `Escape` closes an open calendar and stops the event before a capture listener on `document` (the focus trap of a drawer) hears it; when closed it does nothing, so a drawer still closes;
- a click between the buttons (a weekday heading) keeps the focus in the calendar, so `Escape` still closes the calendar and not the drawer;
- the month follows the last readable date, also while typing, and otherwise the arrows and dropdowns;
- `pointerdown` and `focusin` outside close it, inside they do not;
- the last month follows `calendarYearsAhead`, and a later stored date widens the range.

## Modes

- dayOnly: calendar on demand, no time, exact local noon;
- monthOnly: first Jalali day/noon across ordinary, Nowruz, and leap boundaries;
- dayAndTime: a chosen day keeps the time of the last readable value, also after a half-typed text;
- timeOnly existing: no calendar, no combobox role, and the day kept, also after a half-typed time;
- timeOnly empty: deterministic documented baseline rather than current-clock leakage;
- hour/minute: a missing, partial, 24+ or 60+ part is unreadable, never rolled over.

## Formatting and cell

- Persian versus Latin digits affect digits only;
- timezone changes formatted output without mutating storage;
- null/invalid field display is empty, and an em dash with `readOnly`;
- null/invalid cell display is an em dash;
- timezone/control mismatch is either prevented or documented.

## Virtual timestamps

`withJalaliTimestamps` returns a new top-level array and defaults both `createdAtJalali` and `updatedAtJalali`. Each is text, virtual, read-only, and populated from root sibling timestamps in `afterRead`.

Test independent opt-out, formatted source, missing source returning null, duplicate-name throw, consumer hook order, and protected structural settings. Root-collection usage is guidance; nested `siblingData` may not contain root timestamps.

## Test layers

Keep pure calendar/formatter tests fast. Add component tests for state and controls, then one real Payload Admin/browser smoke for Import Map, rendering, selection, clear, read-only, and accessibility. Component tests mount the built component with `test/admin-harness.mjs`, which stubs `@payloadcms/ui` and the React hooks; it does not render child components. Do not claim the full matrix has passed until a real Admin run covers the rest.
