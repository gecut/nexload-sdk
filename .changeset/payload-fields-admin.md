---
"@nexload-sdk/payload-fields": major
---

Keep the cursor in the Admin inputs, and give the page and the styles of the host control over the fields.

| | Before | After |
| --- | --- | --- |
| Typing in the middle of a date or an amount | the cursor jumps to the end | it stays |
| `125,5` typed or pasted as an amount | `1255` | unreadable, the save is refused |
| Amount that the config or the permissions lock | a read-only `<input>` | `<span class="money-field__text">` |
| Message about an unreadable amount or date | after the input, with each key | before the input, after the press or the key that leaves the field; still a direct child of the field |
| Date input | `dir="ltr"` | the direction of the page |
| Placeholder of an empty date | `yyyy/MM/dd` | an example such as `۱۴۰۵/۰۱/۳۱`, or `admin.placeholder` |
| Calendar style | outside a cascade layer | in `@layer payload-default` |
| Clear button while the form loads or saves | gone | disabled |
| `admin.className`, `style`, `width` and `placeholder` of a slug, date, amount or Iranian text field | ignored | used |
| `IRR` field shown in toman | the last digit in rials is hidden, and an undone edit loses it | one decimal in the input |
| A linked cell in a list in a drawer | opens the whole document | chooses the row |
| A failed slug generator | nothing to see | a message below the button |

What to do, in the CSS and the tests of your panel:

```css
/* before */
.money-field:has(> input:read-only) { background: none; }
.jalali-date-field__input { direction: rtl; }
.jalali-date-field > p[role="alert"] { order: -1; }

/* after: the last two rules can go */
.money-field:has(> .money-field__text) { background: none; }
```

- `.money-field > input + span` does not match a locked amount. Use `.money-field__currency`.
- A class that you set in `admin.className` now reaches the page. Check that its rules fit.
- Rules for the calendar can move into a layer of your own. The ones without a layer still win.
- A test that expects the message while somebody types must leave the field first.

New classes: `money-field__text`, `money-field__currency`, `money-field__error`, `jalali-date-field__error`, `slug-field-component__control` and `slug-field-component__error`. The amount is in the first HTML of the server now.
