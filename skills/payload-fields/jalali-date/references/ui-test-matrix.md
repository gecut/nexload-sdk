# UI test matrix

## Field state

- valid initial ISO hydrates selected state and formatted Jalali text;
- external value update refreshes selection;
- null/invalid value renders safely without NaN controls;
- an unreadable text sends `UNREADABLE_ENTRY`, stays visible, and shows one alert while `FieldError` stays silent;
- after a remount with `UNREADABLE_ENTRY` the day and time come from `initialValue`;
- clear button and DayPicker deselect call `setValue(null)`;
- read-only disables calendar/time and hides clear;
- label targets a real input.

## Modes

- dayOnly: calendar visible, time hidden, exact local noon;
- monthOnly: first Jalali day/noon across ordinary, Nowruz, and leap boundaries;
- dayAndTime: a chosen day keeps the time of the last readable value, also after a half-typed text;
- timeOnly existing: calendar hidden and the day kept, also after a half-typed time;
- timeOnly empty: deterministic documented baseline rather than current-clock leakage;
- hour/minute: a missing, partial, 24+ or 60+ part is unreadable, never rolled over.

## Formatting and cell

- Persian versus Latin digits affect digits only;
- timezone changes formatted output without mutating storage;
- null/invalid field display is empty;
- null/invalid cell display is an em dash;
- timezone/control mismatch is either prevented or documented.

## Virtual timestamps

`withJalaliTimestamps` returns a new top-level array and defaults both `createdAtJalali` and `updatedAtJalali`. Each is text, virtual, read-only, and populated from root sibling timestamps in `afterRead`.

Test independent opt-out, formatted source, missing source returning null, duplicate-name throw, consumer hook order, and protected structural settings. Root-collection usage is guidance; nested `siblingData` may not contain root timestamps.

## Test layers

Keep pure calendar/formatter tests fast. Add component tests for state and controls, then one real Payload Admin/browser smoke for Import Map, rendering, selection, clear, read-only, and accessibility. Component tests mount the built component with `test/admin-harness.mjs`, which stubs `@payloadcms/ui` and the React hooks; it does not render child components. Do not claim the full matrix has passed until a real Admin run covers the rest.
