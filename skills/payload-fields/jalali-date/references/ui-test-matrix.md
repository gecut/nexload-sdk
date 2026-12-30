# UI test matrix

## Field state

- valid initial ISO hydrates selected state and formatted Jalali text;
- external value update refreshes selection;
- null/invalid value renders safely without NaN controls;
- the text and the cursor stay while somebody types in the middle of a date, also when the form hands the older value back one render late;
- an unreadable text sends `UNREADABLE_ENTRY`, stays visible, and shows one alert after the press or key that leaves the field, while `FieldError` stays silent;
- a pressed day, clear button or button below keeps its click when the text was unfinished;
- a Gregorian date such as `2025-09-24` is unreadable;
- after a remount with `UNREADABLE_ENTRY` the day and time come from `initialValue`;
- after that remount the input shows a word of the Admin's language, and the form state keeps `UNREADABLE_ENTRY`;
- the clear button names the field and gives the focus back to the input without opening the calendar;
- `admin.readOnly` of the config locks the field like the `readOnly` prop;
- the clear button calls `setValue(null)`; a second click on the chosen day does not clear;
- `readOnly` shows text (or `—`) without input, calendar and clear button;
- `disabled` from `useField` (loading, saving) keeps the input as read-only and the clear button disabled, and does not open the calendar;
- label targets a real input; with `readOnly` its target is the text.

## Calendar

- closed at first; a click and `ArrowDown` open it, and `aria-expanded` follows;
- it opens below the input when it fits there, above only when it fits there completely, otherwise below, also when there is more room above; a scroll box around the field, like the sidebar of a document, limits the room above; the side stays until it closes, and a second opening decides again;
- opening moves nothing: the page, the drawer and the input are at the same place before and after, and the first painted frame shows the final side;
- in the sidebar of a document, at every height of the window, the month arrows can be reached;
- a field that turns read-only while the calendar is open has a closed calendar when it can be edited again;
- with `--jalali-date-calendar-position: static` it stands below the input at every place in the window;
- above the input the month arrows stay at their place through months of five and six weeks;
- every click of a double or slow triple click on an input at the lower edge reaches the input, also when it is wider than the calendar and buttons stand above and below;
- a double click whose second click lands on the calendar, across the edge of the input, neither chooses a day nor moves the focus; a new click, a click with `detail` 0 and Enter choose a day at once;
- a chosen day sets the value, closes it and returns the focus;
- the second and third click of a double or triple click on a day press nothing under the calendar, neither a button nor a checkbox, below and above the input; one normal click right after it works, and after a choice by key or touch nothing is stopped;
- after a choice by touch the focus is on the control and not in the input; after a mouse, a pen or a key it is in the input, also on a device with a touch screen;
- `Escape` closes an open calendar and stops the event before a capture listener on `document` (the focus trap of a drawer) hears it; when closed it does nothing, so a drawer still closes;
- a click between the buttons (a weekday heading) keeps the focus in the calendar, so `Escape` still closes the calendar and not the drawer;
- the month follows the last readable date, also while typing, and otherwise the arrows and dropdowns;
- `pointerdown` and `focusin` outside close it, inside they do not;
- the last month follows `calendarYearsAhead`, and a later stored date widens the range;
- with `min` and `max` only the days that the save accepts can be chosen, in a browser of another time zone too.

## Filter

Check it in the real `WhereBuilder` of Payload, because Payload gives the component neither its value nor its place:

- each operator gives the right edge of the day, and a change of the operator keeps the text;
- a second condition, a second group, and the removal of the first one change only their own value;
- a link with a filter shows the Jalali text;
- a day that Payload's own picker stored is found.

## Modes

- dayOnly: calendar on demand, no time, noon in the timezone of the field;
- monthOnly: first Jalali day/noon across ordinary, Nowruz, and leap boundaries;
- dayAndTime: a chosen day keeps the time of the last readable value, also after a half-typed text;
- timeOnly existing: no calendar, no combobox role, and the day kept, also after a half-typed time;
- timeOnly empty: deterministic documented baseline rather than current-clock leakage;
- hour/minute: a missing, partial, 24+ or 60+ part is unreadable, never rolled over.

## Formatting and cell

- Persian versus Latin digits affect digits only;
- `display` changes formatted output without mutating storage;
- null/invalid field display is empty, and an em dash with `readOnly`;
- null/invalid cell display is an em dash;
- a cell in the first column opens the document on a page and chooses the row in a drawer.

## Virtual timestamps

`withJalaliTimestamps` returns a new top-level array and defaults both `createdAtJalali` and `updatedAtJalali`. Each is text, virtual, read-only, and populated from root sibling timestamps in `afterRead`.

Test independent opt-out, formatted source, missing source returning null, duplicate-name throw, consumer hook order, and protected structural settings. Root-collection usage is guidance; nested `siblingData` may not contain root timestamps.

## Test layers

Keep pure calendar/formatter tests fast. Add component tests for state and controls, then one real Payload Admin/browser smoke for Import Map, rendering, selection, clear, read-only, and accessibility. Component tests mount the built component with `test/admin-harness.mjs`, which stubs `@payloadcms/ui` and the React hooks; of the child components it renders only those of this package. `pnpm -C packages/payload-fields check:browser` runs the built components in Chromium, in the real form and list filter of Payload. Do not claim the full matrix has passed until a real Admin run covers the rest.
