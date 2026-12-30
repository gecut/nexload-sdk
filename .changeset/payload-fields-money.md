---
"@nexload-sdk/payload-fields": major
---

Read the text of an amount exactly, or refuse it. Before, Payload stored the digits before the first separator or word, and the parser joined groups of any length.

| | Before | After |
| --- | --- | --- |
| `create({ data: { price: "125,000 تومان" } })` with `payloadFieldsPlugin()` | `125` stored | refused at `price` |
| `"125هزار"` or `"125_000"` with the plugin | `125` stored | refused |
| `"125,5"` or `"1,2,3"` with the plugin | `1255` or `123` stored | refused |
| `"1,250.50"` for an integer amount, with the plugin | `1` stored | refused; a draft without validation keeps `1250.5` |
| `"125,000"` in a group without a name | `125` stored | `125000` stored |
| `parseMoneyToMinorUnits("125,5", "IRT")` | `1255` | throws a `TypeError` |
| `parseMoneyToMinorUnits("۱۲۵،۰۰۰", "IRT")`, Persian comma | throws a `TypeError` | `125000` |
| `moneyField({ display: { digits: "latin" } })` | Persian digits | Latin digits |
| "Equals 1250" in the list filter of an `IRR` field with `displayCurrency: "IRT"` | finds 1,250 rials, shown as 125 toman | finds 1,250 toman |

What to do:

- Send a number of minor units, or text whose separators stand between groups of three digits:

  ```ts
  await payload.create({ collection: "products", data: { price: "125,000 تومان" } }); // before
  await payload.create({ collection: "products", data: { price: 125000 } }); // after
  ```

- Pass raw text to `parseMoneyToMinorUnits`. Code that strips separators first brings the wrong amounts back:

  ```ts
  parseMoneyToMinorUnits(text.replaceAll(",", ""), "IRT"); // before
  parseMoneyToMinorUnits(text, "IRT"); // after; a TypeError means "not an amount"
  ```

- Remove `digits: "latin"` where the panel must keep Persian digits. A `locale` that you set still wins.
- Run `pnpm payload generate:importmap` for the new list filter, `@nexload-sdk/payload-fields/admin/money-filter`. It reads an amount in the currency that the list shows. Until then, and for an amount in any container (a group, a tab, a `row` or a `collapsible`, with or without a name), Payload shows its own filter, which takes minor units of the stored currency. Links with a filter keep their meaning, because the query still holds minor units.
- Send `blockType` with each row of a `blocks` field. Without it an amount is read only when every block that has the name uses it as an amount.
- Look for amounts that an older version cut, for example prices under 1,000 in a table of large ones.

The plugin is still needed for text: without it Payload stores `"125,000"` as `125` before any hook of the field runs. It does not read money in the blocks of a rich text.

Fixed: a negative amount reads its own text again, and with Latin digits its minus stays in front of the digits in an RTL panel. A refusal names a field whose label is a function by that label. `formatMoney` keeps its last 50 number formats, so a list no longer builds one for each cell.
