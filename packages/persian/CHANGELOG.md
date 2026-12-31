# @nexload-sdk/persian

## 2.0.0

### Major Changes

- 0c0011f: Ship ES modules only. The CommonJS builds are gone.

  |                                      | Before                                                        | After                                                                                                                |
  | ------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
  | Files                                | `dist/index.mjs` and `dist/index.cjs`                         | `dist/index.js`                                                                                                      |
  | `require("@nexload-sdk/logger")`     | loads the CommonJS build                                      | loads the ES module, on Node.js 22.12 or later                                                                       |
  | Node.js                              | not stated; `persian` `>=20`, `payload-revalidate` `>=20.9.0` | `>=22.12.0`; `healthcheck-payload`, `payload-hooks` and `payload-revalidate` `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
  | `zod` for `@nexload-sdk/persian/zod` | `>=4.1.0 <5.0.0`                                              | `>=4.6.0 <5.0.0`                                                                                                     |

  What to do:

  - Update the Node.js image. An `import` needs no other change, and neither does a `require()` of an entry point.
  - A path into `dist`, for example in a bundler alias or a patch file, now ends in `.js`. Prefer the entry points of the package.
  - A tool that cannot load an ES module with `require()`, for example Jest without its ES module mode, needs a setting that transforms or imports these packages.
  - TypeScript reads the types under `moduleResolution` `Bundler`, `Node16` or `NodeNext`. The packages have no `main` and no top-level `types` any more, so the old `node` resolution does not find them.

  The declarations now resolve under NodeNext, for `import` and for `require()`. Entry points of one package share their code, so their module state exists once, and the packages are marked free of side effects, so a bundler drops an import that you do not use. The packages no longer ship declaration maps, which pointed to sources that are not in the package.

- e771ab1: Accept date text only in full ISO form. Before, other text went to the parser of the JavaScript engine, which made a date from almost anything.

  | Call                                                                                                        | Before                       | After               |
  | ----------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------- |
  | `toValidDate("5")`                                                                                          | a day in 2001                | `null`              |
  | `formatJalali("1404/07/02")`                                                                                | a day in the Jalali year 783 | `null`              |
  | `toValidDate("Wed, 24 Sep 2025 10:30:05 GMT")`                                                              | that instant                 | `null`              |
  | `toValidDate` of `"2024-03"`, `"2024"`, `"2024-3-20"` or `"2024/03/20"`                                     | a date                       | `null`              |
  | `toValidDate(" 2024-03-20")`, a space before the date                                                       | a date                       | `null`              |
  | `formatRelativeTime("5")`                                                                                   | a date                       | `null`              |
  | `toJalali`, `startOfJalaliMonth`, `endOfJalaliMonth`, `startOfJalaliYear`, `endOfJalaliYear` with such text | a result                     | throws `RangeError` |

  Full ISO form is `2024-03-20`, or this date with `T` or a space, `HH:mm`, optional seconds with a fraction, and an optional `Z` or offset. The month and the day have two digits, and no space stands around the text. `Date` objects and epoch milliseconds work as before.

  `parseJalaliDate` and `jalaliDateSchema` now ignore invisible marks such as U+200E and U+200F, which a copy from right-to-left text can hold. Before, `parseJalaliDate("\u200e1404/07/02")` was `null`.

  What to do:

  - Trim text that can have outer spaces. Number text still accepts them, date text does not.
  - Complete a short form such as `2024-03` yourself.
  - Parse any other form and pass a `Date`:

  ```ts
  // before
  formatJalali("1404/07/02");
  formatJalali("Wed, 24 Sep 2025 10:30:05 GMT");
  // after
  formatJalali(parseJalaliDate("1404/07/02"));
  formatJalali(new Date("Wed, 24 Sep 2025 10:30:05 GMT"));
  ```

- e771ab1: Write negative Persian numbers so that they stay readable in right-to-left text, and never throw on a display overflow.

  | Call                                                                       | Before              | After                        |
  | -------------------------------------------------------------------------- | ------------------- | ---------------------------- |
  | `formatNumber(-5)`                                                         | `-۵`                | U+200E, U+2212 and `۵`       |
  | `formatMoney(money(-5, "IRT"))`                                            | `-۵ تومان`          | U+200E, U+2212 and `۵ تومان` |
  | `formatNumber(-0.4, { fractionDigits: 0 })`                                | `-۰`                | `۰`                          |
  | `formatNumber(-0.4, { fractionDigits: 0, digits: "latin" })`               | `-0`                | `0`                          |
  | `formatNumber(-0.001, { fractionDigits: 2, digits: "latin" })`             | `-0.00`             | `0.00`                       |
  | `formatNumber(-5, { digits: "latin" })`                                    | `-5`                | `-5`, no change              |
  | `formatMoney` when the amount in `displayUnit` is beyond the safe integers | throws `RangeError` | `null`                       |
  | `formatMoney` with an unknown `displayUnit`                                | throws `RangeError` | `null`                       |

  Latin output changes only for a negative number that is shown as zero: it has no sign now.

  What to do:

  - Update snapshots and tests that hold a negative Persian number.
  - Text that a machine reads, such as a file, a URL or an API field, needs `digits: "latin"`. `parseNumber` and `parseMoney` read the new sign back.
  - `formatMoney` with `rounding: "error"` still throws for an amount that does not divide, and `convertMoney` still throws on an overflow.

- e771ab1: Read number text strictly, in one pass. `parseNumber`, `parseMoney` and `formatNumber` refuse text with misplaced separators instead of reading it as another number.

  | Call                                             | Before    | After                                                     |
  | ------------------------------------------------ | --------- | --------------------------------------------------------- |
  | `parseNumber("125,5")`                           | `1255`    | `null`                                                    |
  | `parseNumber("1,2,3")`                           | `123`     | `null`                                                    |
  | `parseNumber("12,34")`                           | `1234`    | `null`                                                    |
  | `parseNumber("0,125")`                           | `125`     | `null`                                                    |
  | `parseNumber("1  234")`, two spaces              | `1234`    | `null`                                                    |
  | `parseNumber("125\n300")`, a line break or a tab | `125300`  | `null`                                                    |
  | `parseNumber("1,")`                              | `1`       | `null`                                                    |
  | `parseMoney(text, unit)` with one of these texts | an amount | `null`                                                    |
  | `formatNumber("125,5")`                          | `۱٬۲۵۵`   | throws `RangeError`, as for all text that is not a number |
  | `parseNumber("۱۲۵،۰۰۰")`, Persian comma          | `null`    | `125000`                                                  |
  | `parseNumber("−5")`, U+2212 or U+2013            | `null`    | `-5`                                                      |

  Group separators are `٬`, `,`, `،` or one space character. The first group has one to three digits and does not start with `0`; each later group has exactly three. The decimal point is `.` or `٫` with a digit on both sides. Invisible marks are ignored. The time now grows linearly with the length of the text.

  What to do:

  - Pass the raw text. Remove code that strips commas or spaces before the call: it brings the wrong amounts back.
  - An input that parses on each key now gets `null` while somebody types `125,000`. Keep the raw text in the input and treat `null` as "not finished": show the error when the field loses focus or the person submits, and block the save while the text gives `null`. Never save the last good value in its place: for `125,5` that is 125.
  - Look for text with a decimal comma, for example in files that you import. It was read as a number ten or more times too large, and is `null` now.

- e771ab1: Give the spellings that people use for the same word one search key. `toSearchKey`, `toSearchQuery` and `toSearchIndexText` give new output, so stored keys must be rebuilt.

  | Letter             | Before | After   | `toSearchKey` example |
  | ------------------ | ------ | ------- | --------------------- |
  | `أ`, `إ`, `ٱ`, `آ` | kept   | `ا`     | `آینه` gives `اینه`   |
  | `ؤ`                | kept   | `و`     | `مؤسسه` gives `موسسه` |
  | `ئ`                | kept   | `ی`     | `پائیز` gives `پاییز` |
  | `ۀ`, `ة`           | kept   | `ه`     | `خانۀ` gives `خانه`   |
  | `ـ` (kashida)      | kept   | removed | `سـلام` gives `سلام`  |

  `normalizePersianText` and `slugify` do not change, so names on the page and URLs stay the same.

  What to do, in this order:

  1. Deploy the new version to every service that writes keys or builds queries, and wait until no old instance runs. Do this before step 2: an old service still searches for `آینه` and does not find the rebuilt key `اینه`.
  2. Recompute every stored key in bounded batches that can restart. Do the same for an external search index. For a `searchKeyField` of `@nexload-sdk/payload-fields`, use the SQL statement in the README of that package. Do not save each document again to rebuild its key: in a collection with drafts, an empty update of a published document that has a newer draft writes the draft into the document and unpublishes it.
  3. Check that no old key is left: each stored key equals `toSearchIndexText(...)` or `toSearchKey(...)` of its source values.

  Until step 2 is done, a query with one of these letters can miss a row with an old key.

### Minor Changes

- e771ab1: Add number helpers, accept more landline forms, and use less time, memory and bundle size.

  - `normalizeNumberText(input)` in `./digits` returns the text of a number as ASCII with every written digit, or `null`. Use it when the value must not go through a float.
  - `formatNumber` has the option `minimumIntegerDigits`: `formatNumber(5, { minimumIntegerDigits: 2 })` is `۰۵`.
  - `validateIranLandline`, `normalizeIranLandline`, `isValidIranLandline` and `iranLandlineSchema` accept round brackets, dots and a bare `98`: `(021) 88888888`, `021.8888.8888`, `982188888888`.
  - `findProvince` accepts everyday spellings such as `اذربایجان شرقی`, and no longer normalizes every province name on each call.
  - The package keeps `Intl` formatters for at most 50 time zones, the ones used last. Before, each spelling of a zone name stayed in memory. A date asks the zone about half as often, and `formatRelativeTime` and `fractionDigits` do not build a formatter on each call.
  - A bundle that uses one function from the root no longer holds the table of provinces, also when the bundler does not read `sideEffects`. A bundle with one schema of `./zod` goes from about 455 kB to 77 kB minified with esbuild. Write `import * as z from "zod"` in your own code too: with esbuild, one `import { z } from "zod"` keeps all of Zod.
  - The documentation says how to give `formatRelativeTime` its time under Next.js Cache Components.

## 1.2.0

### Minor Changes

- Minor release of all published packages: ship the bundled agent skills and the nexload way doctrine.

### Patch Changes

- 20a52f0: Ship the agent skills that document each package inside its published tarball, under `skills/<skill-name>/SKILL.md`, so the skill always matches the installed version. The README of each package lists its skills.

## 1.1.0

### Minor Changes

- 19bc082: Add `escapeLikePattern`, `toSearchQuery`, and `toSearchIndexText` to `@nexload-sdk/persian/text` (and root re-exports), and fix `toSearchKey` to collapse whitespace and trim after diacritic removal and ZWNJ-to-space conversion.
  - **Rebuild stored keys:** Any stored search keys generated with the previous `toSearchKey` output (which could leave extra or leading/trailing spaces around ZWNJs) must be rebuilt.
  - **Postgres-only literal wildcards:** `toSearchQuery` and `escapeLikePattern` escape `\`, `%`, and `_` with `\`, which PostgreSQL treats as literal characters by default; SQLite has no default `ESCAPE` character, so literal-wildcard matching is Postgres-only.

## 1.0.0

### Major Changes

- f4c1346: First release: zero-dependency Persian and Iranian utilities (digits, text, mobile, identity, bank, money, Jalali date, relative time, provinces) with optional Zod 4 schemas under `./zod`.
