# Persian Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix every confirmed defect of `@nexload-sdk/persian` for the next major: linear and strict number parsing, readable negative numbers, bounded formatter caches, ISO-only date text, and search keys that match everyday spelling.

**Architecture:** The package keeps its eleven entry points. Two internal modules appear under `src/shared/`: `invisible.ts` (used by `digits` and `text`) and `wall-clock.ts` (used by `date` and `relative`). One new public function, `normalizeNumberText` in `./digits`, is the only place that decides which text is a number; `parseNumber`, `parseMoney` and later `payload-fields` use it.

**Tech Stack:** TypeScript 6.0.3, ESM, `node:test` on the built `dist`, Zod 4.6.7 (optional peer), esbuild through `@nexload-sdk/bundler`.

**Spec:** [`docs/superpowers/specs/2026-12-30-next-major-design.md`](../../specs/2026-12-30-next-major-design.md): sections 4 (R1, R2, R4, R5, R7), 5 "persian and payload-fields", 6, 7 and 8.

**Inputs outside the repository:** `/tmp/claude-0/s/201295697200/scratchpad/find/persian.json` (findings; `correctedFix` wins over `fix`) and `testgaps.json` in the same folder.

## Global Constraints

- Work only in `/home/user/wt/persian` on `unit/persian`. Change only `packages/persian`, its docs and its skill. Never edit another worktree, the main checkout or the consumer repository.
- ESM only; relative imports in `src` carry `.js`. Node `>=22.12.0`; Zod peer `>=4.6.0 <5.0.0`. The core has no runtime dependency.
- No edit of `pnpm-lock.yaml`, the catalog, `turbo.json`, workflows, `scripts/tests`, `CHANGELOG.md` or a package `version`. Do not commit `apps/docs/src/generated` or `apps/docs/public`.
- No function that parses or formats reads the clock, except `formatRelativeTime` without `now` (R4). Every cache has a documented bound (R2).
- Internal modules are not exported from an entry point.
- Never skip, weaken or delete a test to get green. Two existing assertions change on purpose; Tasks 2 and 5 name them.
- Before touching a `catch` block, load `/home/user/wt/persian/skills/logger/SKILL.md`. This package has no logger: a `catch` that turns bad input into the documented `null` stays without a log.
- Prefix turbo, tsc, eslint and full suites with `/tmp/claude-0/s/201295697200/scratchpad/bin/heavy` (written `heavy` below; it may wait, so use a long timeout). Pass `--concurrency=2` to turbo. Never nest `heavy`.
- Tests import from `../dist/`. Build before a single test file: `heavy pnpm exec turbo run build --filter=@nexload-sdk/persian --concurrency=2`, then `node --test test/<file>` in `packages/persian`.
- If a timing test fails, rerun it alone before you judge it. Stop only processes that you started.
- Public repository: comments and messages state the behaviour, not how to attack an old version; no names of real shops, people or hosts. Plain, short English. In tests write invisible characters as `\u` escapes.
- No push, no publish. Conventional Commits with only the paths of the task. End each message with a blank line and exactly:
  `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_0173SjJuyR3n6bYveCaP8ZU7`

## Review Focus

1. A decimal comma after a zero, `"0,125"`: three digits follow, but it is no group. It must be `null`, not 125. (Task 1)
2. Somebody types `125,000` key by key: an unfinished group gives `null`, never a wrong amount. (Task 1)
3. A negative amount is copied from the page and pasted into a field: the new sign must be readable again. (Task 2)
4. A zone with a half-hour clock change or a skipped day: fewer lookups must not change one result. (Task 3)
5. A visitor types one spelling and the product has the other: every token of `toSearchQuery` must occur in `toSearchIndexText`, also in words with a ZWNJ. (Task 5)

## Findings map

| Finding | Task | Finding | Task |
| --- | --- | --- | --- |
| fields-01 quadratic parse | 1 | fields-24 minus sign, `-۰` | 2 |
| fields-04 misplaced separators | 1 | fields-32 search spelling | 5 |
| fields-05 `،`, U+2212, invisible marks | 1 | fields-33 landline forms | 6 |
| fields-09 number formatter per call | 2 | fields-34 `formatMoney` overflow | 2 |
| fields-10 formatter per relative time | 3 | fields-35 province lookup | 5 |
| fields-11 eight zone lookups | 3 | fields-36 provinces in the bundle | 7 |
| fields-12 unbounded zone cache | 3 | fields-39 `minimumIntegerDigits` | 2 |
| fields-22 junk date text | 4 | consumer-17 default clock | 3 (test), 8 (docs) |

Test gaps closed here: long input and wrong grouping in `parseNumber` and `parseMoney` (1); display overflow (2); zone cache size, clock reads (3); non-ISO text (4); hamza forms, U+06C0 and kashida (5); landline forms (6).

Added without a finding: `./zod` imports Zod as a namespace (7). Measured with esbuild on Zod 4.6.7: an entry with one schema goes from 455 kB to about 76 kB minified. The design decides the same for `payload-schema`.

## Deferred

No finding is deferred. Two test gaps that name persian code belong to other units:

- `parseMoneyToMinorUnits` with wrong grouping: the function is in `payload-fields`. That unit uses `normalizeNumberText`.
- A real Next.js prerender that calls `formatRelativeTime`: part of the fixture app of design section 7, built after all units. Task 3 proves here which calls read the clock.

## API for other units

| Export | Change |
| --- | --- |
| `./digits` `normalizeNumberText(input: string \| number \| null \| undefined): string \| null` | New. ASCII text `-?\d+(\.\d+)?`, or `null` |
| `./digits` `parseNumber(input)` | Same signature. Refuses misplaced separators, and a tab or a line break between digits; accepts `،`, `−`, `–` and invisible marks |
| `./digits` `NumberFormatOptions` | New optional `minimumIntegerDigits?: number` (1 to 21) |
| `./digits` `formatNumber(value, options?)` | Negative Persian output starts with U+200E U+2212; a zero has no sign. A string that `parseNumber` refuses throws `RangeError`, as before |
| `./money` `parseMoney(input, unit)` | Same signature, rules of `parseNumber` |
| `./money` `formatMoney(value, options?)` | `null` instead of a `RangeError` on overflow and for an unknown `displayUnit` |
| `./date` `toValidDate(input, options?)` | A string must be ISO shaped, otherwise `null` |
| `./text` `toSearchKey`, `toSearchQuery`, `toSearchIndexText` | Same signatures, new output for some letters. Stored keys must be rebuilt |
| `./identity` `validateIranLandline`, `normalizeIranLandline`, `isValidIranLandline` | Accept brackets, dots and a bare `98` |

What `payload-fields` has to do:

- Refuse money text that `parseNumber` refuses, in `normalizeMoneyValue` of `src/plugin.ts`. Today it hands the original text back, Payload runs `parseFloat` on it before the field hooks, and `parseFloat` stops at the first separator: `"1234,567"` is stored as 1234, `"125,5"` as 125, `"1,2,3"` as 1, without an error. This must land in the same release as Task 1. Return `parseNumber(trimmed) ?? NaN`, never the raw text: the `beforeValidate` hook of the money field refuses `NaN` with its own message, and a fraction such as `"1,234.5"` stays a number that validation refuses (today it becomes 1). Test it through a real Payload `create` and `update` for a collection and a global, not only through the hook.
- Use `normalizeNumberText` in `parseMoneyToMinorUnits`. Its own normalizer cannot read the sign that `formatNumber` now writes, so an Admin money field with `allowNegative` and without a `locale` refuses its own text on blur.
- Do not alert on `null` while somebody types: `"125,"` and `"125,0"` are unfinished, not wrong (`correctedFix` of fields-04).
- `min` and `max` of `jalaliDateField` as Jalali text such as `"1404/01/01"` now throw `Invalid Jalali date bounds.`; before, they were read as the Gregorian year 1404.

## File Structure

| File in `packages/persian` | Responsibility |
| --- | --- |
| `src/shared/invisible.ts` (new) | `stripInvisible`; `text` re-exports it |
| `src/shared/wall-clock.ts` (new) | Zone formatter cache, wall time of an instant, instant of a wall time |
| `src/digits/index.ts` | Digits, `normalizeNumberText`, `parseNumber`, `formatNumber` |
| `src/date/index.ts`, `src/relative/index.ts` | Public date API on top of `wall-clock` |
| `src/text/index.ts`, `src/geo/index.ts`, `src/identity/index.ts`, `src/money/index.ts`, `src/zod/index.ts` | As today |
| `test/linear.test.mjs`, `test/wall-clock.test.mjs`, `test/clock.test.mjs`, `test/bundle.test.mjs` (new) | Input length, zone lookups and cache, clock reads, bundle content |

---

### Task 1: Number text is read once and strictly

**Files:**
- Create: `packages/persian/src/shared/invisible.ts`, `packages/persian/test/linear.test.mjs`
- Modify: `packages/persian/src/digits/index.ts`, `packages/persian/src/text/index.ts`, `packages/persian/src/money/index.ts`
- Test: `packages/persian/test/digits.test.mjs`, `packages/persian/test/money.test.mjs`

**Interfaces:**
- Produces: `stripInvisible(input: string | number | null | undefined): string` in `shared/invisible.ts`, still exported by `./text`; `normalizeNumberText(input: string | number | null | undefined): string | null` in `./digits`.

- [ ] **Step 1: Write the failing tests** in `digits.test.mjs`

```js
test("parseNumber accepts separators only between groups of three", () => {
  for (const [text, value] of [["1,234,567", 1234567], ["1,234.5", 1234.5], ["1 234 567", 1234567], ["1\u00a0234", 1234], ["1,234 567", 1234567], ["00012", 12], ["0.125", 0.125]])
    assert.equal(parseNumber(text), value, text);
  for (const text of ["125,5", "1,2,3", "1 2 3", "12,34", "1234,567", "1,234,56", "1,234,56.5", "0,125", "1,", ",123", "1,,234", "1  234", "1.234,5"])
    assert.equal(parseNumber(text), null, text);
});
test("an unfinished group is never read as another number", () => {
  assert.deepEqual([..."125,000"].map((_, i) => parseNumber("125,000".slice(0, i + 1))), [1, 12, 125, null, null, null, 125000]);
});
test("parseNumber reads the Persian comma, the minus signs and text with invisible marks", () => {
  assert.equal(parseNumber("۱۲۵،۰۰۰"), 125000);
  for (const text of ["\u22125", "\u20135", "-5", "- 5", "\u200e\u2212۵", "\u200f-\u200e۵", "\u2066−۵\u2069"]) assert.equal(parseNumber(text), -5, text);
  for (const text of ["\u2212", "\u2212\u22125", "5-", "+5"]) assert.equal(parseNumber(text), null, text);
});
test("normalizeNumberText keeps the written digits", () => {
  assert.equal(normalizeNumberText("\u200e\u2212۱٬۲۳۴٫۵۰"), "-1234.50");
  assert.equal(normalizeNumberText("9007199254740993"), "9007199254740993");
  assert.equal(normalizeNumberText(12.5), "12.5");
  for (const input of ["", "125,5", "5.", ".5", null, undefined]) assert.equal(normalizeNumberText(input), null);
});
```

In `money.test.mjs`: `parseMoney("۱۲۵،۰۰۰", "IRT")` equals `{ amount: 125000, unit: "IRT" }`; `parseMoney("\u2212۵", "IRR")` equals `{ amount: -5, unit: "IRR" }`; `"125,5"`, `"1,2,3"`, `"1,250.50"`, `"125,000 تومان"` and `"125هزار"` give `null`.

- [ ] **Step 2: Write the ratio test** in `linear.test.mjs`. Both samples hold the same number of characters, so machine load and timer noise hit both alike: linear work gives a ratio near 1, quadratic work a ratio near 16.

```js
const best = (run) => { const start = performance.now(); run(); return performance.now() - start; };
function lengthPenalty(parse, unit) {
  const short = unit.repeat(2_000 / unit.length), long = unit.repeat(32_000 / unit.length);
  let many = Infinity, one = Infinity;
  for (let round = 0; round < 5; round++) {
    many = Math.min(many, best(() => { for (let i = 0; i < 16; i++) parse(short); }));
    one = Math.min(one, best(() => parse(long)));
  }
  return one / many;
}
```

  Test `"one long text costs no more than the same text in pieces"`: for the units `"."`, `"1"`, `"۱"`, `" "`, `"1."`, `"1,"`, `"1 "` and `"\u200e"` and the functions `parseNumber`, `normalizeNumberText` and `(text) => parseMoney(text, "IRT")`, assert `lengthPenalty(...) < 4`, with the unit in the message. Add one valid grouped text for the same functions: `(text) => parse("1" + text)` with the unit `",234"`.

- [ ] **Step 3: Build and run both files.** Expected: FAIL, with a ratio of about 16 for `"."` (measured before the change), `parseNumber("125,5")` is 1255 and `normalizeNumberText` is not exported.

- [ ] **Step 4: Implement**

  - Move `stripInvisible` unchanged to `shared/invisible.ts`; `text/index.ts` keeps `export { stripInvisible } from "../shared/invisible.js"` and imports it for its own use.
  - `normalizeNumberText`: strip invisible marks, convert digits, trim. Read an optional sign (`-`, U+2212, U+2013; written as `-`) and whitespace after it. Then one loop over the characters, without a regular expression over the whole text. State: digits in the current run, whether a separator was seen, whether the point was seen.
    - A separator is `٬`, `,`, `،` or one space character (Unicode `Zs`); a tab or a line break is none, because it separates two numbers. Different separators may mix. The first group has 1 to 3 digits and does not start with `0`; every later group has exactly 3. No separator after the point.
    - The point is `.` or `٫`, at most once, with a digit on both sides; the last group before it is complete.
    - Any other character returns `null` at once.
  - `parseNumber` is `Number(normalizeNumberText(input))` with today's limit of `Number.MAX_SAFE_INTEGER`.
  - `parseMoney` returns `null` when the normalized text contains `.`. It scans the text once: no `parseNumber` call after `normalizeNumberText`.
  - No length cap. State the accepted form in the doc comment of `normalizeNumberText`.

- [ ] **Step 5: Run** `heavy pnpm exec turbo run test lint --filter=@nexload-sdk/persian --concurrency=2`. Expected: PASS; no existing assertion changes.
- [ ] **Step 6: Commit** `fix(persian)!: read number text in one pass and refuse misplaced separators`

### Task 2: Number and money output

**Files:**
- Modify: `packages/persian/src/digits/index.ts`, `packages/persian/src/money/index.ts`
- Test: `packages/persian/test/digits.test.mjs`, `packages/persian/test/money.test.mjs`

**Interfaces:**
- Consumes: `parseNumber` of Task 1, which reads U+200E and U+2212.
- Produces: `NumberFormatOptions` with `minimumIntegerDigits?: number`.

- [ ] **Step 1: Write the failing tests**

```js
test("a negative Persian number carries its sign on the left, a zero carries none", () => {
  assert.equal(formatNumber(-5), "\u200e\u2212۵");
  assert.equal(formatNumber(-1234.5, { fractionDigits: 2 }), "\u200e\u2212۱٬۲۳۴٫۵۰");
  assert.equal(formatNumber(-1234, { digits: "latin" }), "-1,234");
  assert.equal(formatNumber(-0.4, { fractionDigits: 0 }), "۰");
  assert.equal(formatNumber(-0.4, { fractionDigits: 0, digits: "latin" }), "0");
  assert.equal(formatNumber(-0, { fractionDigits: 1 }), "۰٫۰");
  for (const value of [-5, -1234.5, -1234567, 0.25]) assert.equal(parseNumber(formatNumber(value)), value);
});
test("minimumIntegerDigits pads before grouping", () => {
  assert.equal(formatNumber(1, { minimumIntegerDigits: 2 }), "۰۱");
  assert.equal(formatNumber(12, { minimumIntegerDigits: 2 }), "۱۲");
  assert.equal(formatNumber(-1, { minimumIntegerDigits: 2, digits: "latin" }), "-01");
  assert.equal(formatNumber(1.5, { minimumIntegerDigits: 4, digits: "latin" }), "0,001.5");
  for (const minimumIntegerDigits of [0, 22, 1.5, NaN]) assert.throws(() => formatNumber(1, { minimumIntegerDigits }), RangeError);
});
```

  - `"fractionDigits builds one formatter per value"`: replace `Intl.NumberFormat` with a `Proxy` whose `construct` trap counts, restore it in `finally`. After one call with `fractionDigits: 3`, 100 more calls and one with `3.7` construct 0; `fractionDigits: 101` and `-1` throw `RangeError` each time.
  - Existing assertion changed on purpose: `formatNumber(-1000, { grouping: false })` is now `"\u200e\u2212۱۰۰۰"`.
  - In `money.test.mjs`: `formatMoney(money(Number.MAX_SAFE_INTEGER, "IRT"), { displayUnit: "IRR" })` and the same with `-Number.MAX_SAFE_INTEGER` are `null`; `formatMoney(money(1, "IRT"), { displayUnit: "USD" })` is `null`; `formatMoney(money(-5, "IRT"))` is `"\u200e\u2212۵ تومان"`; `formatMoney(money(12505, "IRR"), { displayUnit: "IRT", rounding: "error" })` still throws `RangeError`, as documented; `convertMoney(money(Number.MAX_SAFE_INTEGER, "IRT"), "IRR")` still throws.

- [ ] **Step 2: Build and run both files.** Expected: FAIL on each new assertion; the counter shows 101 constructions.
- [ ] **Step 3: Implement.** Module-level `Map<number, Intl.NumberFormat>` keyed by `Math.floor(fractionDigits)`: `Intl` accepts 0 to 100, so it holds at most 101 entries; say so in a comment. Take the sign off before padding and grouping; put it back only if a digit other than `0` remains. `formatMoney` tests the unit and the product before it converts; do not catch the error of `convertMoney`.
- [ ] **Step 4: Run** the suite and lint as in Task 1. Expected: PASS.
- [ ] **Step 5: Commit** `fix(persian)!: write a readable minus sign and never throw on a display overflow`

### Task 3: One bounded source of zone formatters

**Files:**
- Create: `packages/persian/src/shared/wall-clock.ts`, `packages/persian/test/wall-clock.test.mjs`, `packages/persian/test/clock.test.mjs`
- Modify: `packages/persian/src/date/index.ts`, `packages/persian/src/relative/index.ts`

**Interfaces:**
- Produces, internal only: `wallFormatter(timeZone: string): Intl.DateTimeFormat` (throws `RangeError` for an unknown zone), `wallTime(instant: number, timeZone: string)`, `utcTime(parts): number`, `resolveWall(target: number, timeZone: string): Date`. These are today's `wallFormatter`, `wall`, `utc` and `resolveWall` of `date/index.ts`, moved.

- [ ] **Step 1: Write the failing tests** in `wall-clock.test.mjs`. Helper: a `Proxy` on `Intl.DateTimeFormat` that counts constructions and a wrapper of `Intl.DateTimeFormat.prototype.formatToParts` that counts calls; both restored in `finally`. Zone spellings: `"asia/tehran"` with letters in upper case by the bits of an index.

  - `"a relative time builds no formatter after the first"`: 100 calls of `formatRelativeTime` with `now` 3 hours later construct 0 (today 100). An unknown zone still gives `null`, also for a 3-hour label.
  - `"the zone cache holds 50 formatters"`: 50 spellings through `toJalali(0, { timeZone })`, twice: the second round constructs 0. 51 spellings, twice: the second round constructs 51.
  - `"a zone in use stays cached"`: 200 spellings, with a `toJalali` in `"UTC"` after each: `"UTC"` is constructed at most once.
  - `"an ordinary date asks the zone at most four times"`: `fromJalali({ year: 1404, month: 7, day: 2 })` and `toValidDate("2025-09-24T10:30:00")` make at most 4 `formatToParts` calls (today 8), `endOfJalaliYear("2025-09-24T10:30:00Z")` at most 5 (today 9).
  - `"clock changes resolve as before"`: the test file holds a copy of today's algorithm as reference (four offsets, four candidates, smallest valid candidate, else `target` minus the smallest offset). Compare it with `toValidDate(<offsetless ISO>, { timeZone })` every 15 minutes over 4 days from: Tehran 1935-06-10, 2021-03-20 and 2021-09-20; New York 2024-03-09 and 2024-11-02; `Australia/Lord_Howe` 2024-04-06; `Pacific/Apia` 2011-12-28. This passes before and after.

- [ ] **Step 2: Write `clock.test.mjs`.** Replace `globalThis.Date` with a subclass that throws `"clock read"` for `new Date()` without arguments and for `Date.now()`; restore it in `finally`; pass dates as ISO strings.

  - No throw from: `formatRelativeTime(date, { now })`, `formatRelativeTime(null)`, `formatRelativeTime("bad")`, `formatJalali`, `formatJalaliPattern`, `parseJalaliDate`, `toJalali`, `fromJalali`, the four `startOf…`/`endOf…` functions, `formatNumber`, `formatMoney`.
  - `formatRelativeTime(date)` without `now` throws `"clock read"`: the one documented clock read.

- [ ] **Step 3: Build and run both files.** Expected: FAIL on the constructions, the cache size, the call counts and `formatRelativeTime(null)`; the comparison passes.
- [ ] **Step 4: Implement**

  - Cache: `Map` with a limit of 50. A hit moves the entry to the end; a miss above the limit drops the first entry. The key stays the given string. An unknown zone is not stored.
  - `resolveWall`: remember the offset of each instant within the call. Collect the distinct offsets at `target`, one day before, one day after and `target - offset(target)`. A candidate `target - o` is valid when the offset there is `o`. The result rule does not change.
  - `formatRelativeTime`: read `date` first and return `null` before the clock; check the zone with `wallFormatter(options.timeZone ?? TEHRAN_TIME_ZONE)` in place of its own formatter.
  - `date/index.ts` does not re-export the internal functions.

- [ ] **Step 5: Run** the suite and lint, then `heavy pnpm -C packages/persian run test:tz`. Expected: PASS.
- [ ] **Step 6: Commit** `perf(persian): share one bounded cache of zone formatters`

### Task 4: Date text is ISO text

**Files:**
- Modify: `packages/persian/src/date/index.ts`
- Test: `packages/persian/test/date.test.mjs`

**Interfaces:**
- Produces: `toValidDate(input: DateInput | null | undefined, options?: ZoneOptions): Date | null` accepts a string only in the ISO form of `parseIsoDate`; `Date` objects and epoch milliseconds are unchanged.

- [ ] **Step 1: Write the failing test**

```js
test("text that is not ISO shaped is no date", () => {
  for (const text of ["5", "2025", "2025-09", "abc 7", "1404/07/02", "2025/09/24", "Wed, 24 Sep 2025 10:30:05 GMT", "Sep 24, 2025", " 2025-09-24", "", "+002025-09-24T00:00:00Z"]) {
    assert.equal(toValidDate(text), null, text);
    assert.equal(formatJalali(text), null, text);
    assert.throws(() => toJalali(text), RangeError);
  }
  assert.equal(toValidDate(5)?.getTime(), 5);
  assert.equal(toValidDate(new Date("2025-09-24T10:30:05Z"))?.toISOString(), "2025-09-24T10:30:05.000Z");
});
```

  Add to `relative.test.mjs`: `formatRelativeTime("5", { now })` and `formatRelativeTime(now, { now: "abc 7" })` are `null`.

- [ ] **Step 2: Build and run.** Expected: FAIL, `toValidDate("5")` is a date in 2001.
- [ ] **Step 3: Implement:** every string goes to `parseIsoDate`; the engine's own text parser is not used any more. Drop the two prefix checks that this makes redundant.
- [ ] **Step 4: Run** the suite, lint and `test:tz`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(persian)!: refuse date text that is not ISO shaped`

### Task 5: Search keys and provinces match everyday spelling

**Files:**
- Modify: `packages/persian/src/text/index.ts`, `packages/persian/src/geo/index.ts`
- Test: `packages/persian/test/search.test.mjs`, `packages/persian/test/text.test.mjs`, `packages/persian/test/relative.test.mjs` (holds the province tests)

**Interfaces:**
- Produces: the folding of `toSearchKey`; `toSearchQuery` and `toSearchIndexText` follow because they call it. `normalizePersianLetters`, `normalizePersianText` and `slugify` do not change.

| Letter | Key | Reason |
| --- | --- | --- |
| أ U+0623, إ U+0625, ٱ U+0671, آ U+0622 | ا | People leave out the hamza and the madda |
| ؤ U+0624 | و | مؤسسه and موسسه |
| ئ U+0626 | ی | پائیز and پاییز. The form ی + U+0654 already gives ی |
| ۀ U+06C0, ة U+0629 | ه | خانۀ and خانه; the usual reading of ة in Persian names |
| ـ U+0640 | removed | It only stretches a word |

آ, ة and ئ are decided now because stored keys are rebuilt once for this release. زكاة and زکات stay different: a rule for that pair would break the names above.

- [ ] **Step 1: Write the failing tests** in `search.test.mjs`

```js
const SPELLINGS = [["مؤسسه", "موسسه"], ["خانۀ", "خانه"], ["مسأله", "مساله"], ["سـلام", "سلام"], ["آینه", "اینه"], ["إسلام", "اسلام"], ["پائیز", "پاییز"], ["قهوة", "قهوه"], ["آب‌میوه", "اب‌میوه"]];
test("both spellings of a word give one search key", () => {
  for (const [a, b] of SPELLINGS) assert.equal(toSearchKey(a), toSearchKey(b), a);
  assert.equal(toSearchKey("آینۀ مؤسسه"), "اینه موسسه");
  assert.equal(toSearchKey("ـ"), "");
});
test("a query in one spelling finds the text in the other", () => {
  for (const [a, b] of SPELLINGS) for (const [typed, stored] of [[a, b], [b, a]])
    for (const token of toSearchQuery(typed).split(" ")) assert.ok(toSearchIndexText(stored).split(" ").includes(token), `${typed} in ${stored}`);
});
test("display text and slugs keep their letters", () => {
  assert.equal(normalizePersianText("آینۀ مؤسسه"), "آینۀ مؤسسه");
  assert.equal(slugify("مؤسسه آینه"), "مؤسسه-آینه");
});
```

  - Existing assertion changed on purpose in `text.test.mjs`: `toSearchKey("  مـی‌روم ABC ۱۲ ")` is now `"می روم abc 12"`.
  - Provinces: `findProvince("اذربایجان شرقی")?.code` is `"east-azerbaijan"`; for every province `findProvince(p.nameFa)` and `findProvince(p.code)` return the entry itself; `findProvince("constructor")` is `null`. `"a lookup normalizes only its input"`: count calls of `String.prototype.normalize` (restore in `finally`); after one lookup, a lookup of the last province and one miss make 1 call each (today up to 32).

- [ ] **Step 2: Build and run the three files.** Expected: FAIL on the pairs, the kashida and the count; the display test passes.
- [ ] **Step 3: Implement.** Fold inside `toSearchKey` after `normalizePersianText`, with a comment that a change here makes stored keys stale. `findProvince` builds a `Map` from code and key to province on the first call, not at import.
- [ ] **Step 4: Run** the suite and lint. Expected: PASS.
- [ ] **Step 5: Commit** `feat(persian)!: match everyday spelling in search keys`

### Task 6: Landline input in its usual forms

**Files:**
- Modify: `packages/persian/src/identity/index.ts`
- Test: `packages/persian/test/identity.test.mjs`, `packages/persian/test/zod.test.mjs`

- [ ] **Step 1: Write the failing test**

```js
test("landline accepts the written forms that a mobile accepts", () => {
  for (const text of ["(021) 88888888", "021.8888.8888", "982188888888", "+98 (21) 8888-8888", "0098 21 88888888", "(۰۲۱) ۸۸۸۸۸۸۸۸", "\u200e02188888888"]) assert.equal(normalizeIranLandline(text), "02188888888", text);
  for (const text of ["(0912) 345 6789", "989123456789", "9821888888", "2188888888"]) assert.equal(normalizeIranLandline(text), null, text);
  assert.deepEqual(validateIranLandline("()"), { ok: false, reason: "invalid" });
  assert.deepEqual(validateNationalCode("(049)9370899"), { ok: false, reason: "invalid_format" });
});
```

  In `zod.test.mjs`: `iranLandlineSchema().parse("(021) 88888888")` is `"02188888888"`. Cover the other factories that no test calls today with one valid and one invalid value each: `legalIdSchema` (`"10320894878"`, `"10320894877"`), `postalCodeSchema` (`"1991913541"`, `"123"`), `cardNumberSchema` (`"6037991234567893"`, `"6037991234567890"`).

- [ ] **Step 2: Build and run.** Expected: FAIL on the first form.
- [ ] **Step 3: Implement** in `validateIranLandline` only: remove `(`, `)` and `.` after `clean`, and accept the prefix `98` before `[1-8]` and nine digits. `clean` stays as it is for the identifiers.
- [ ] **Step 4: Run** the suite and lint. Expected: PASS.
- [ ] **Step 5: Commit** `fix(persian): accept brackets, dots and a bare country code in landlines`

### Task 7: Bundles hold only what they use

**Files:**
- Create: `packages/persian/test/bundle.test.mjs`
- Modify: `packages/persian/src/geo/index.ts`, `packages/persian/src/zod/index.ts`

- [ ] **Step 1: Write the failing tests.** Take esbuild from the bundler, without a new dependency: `createRequire(createRequire(import.meta.url).resolve("@nexload-sdk/bundler"))("esbuild")`. Bundle from `stdin` with `bundle`, `minify`, `format: "esm"`, `platform: "browser"`, `write: false`.

  - `"a function from the root leaves the province and bank tables out"`: `export { toPersianDigits } from "@nexload-sdk/persian"` contains neither `Kohgiluyeh` nor `Karafarin`. Run it twice: as is, and with a plugin whose `onResolve` returns only `{ path }`, for a bundler that does not read `sideEffects`. The first passes already since the foundation set `sideEffects: false`; the second fails today (3103 bytes, with the provinces).
  - `"one schema does not bring all of Zod"`: `export { iranMobileSchema } from "@nexload-sdk/persian/zod"` is smaller than 150 000 bytes (today 455 195).

- [ ] **Step 2: Run** `node --test test/bundle.test.mjs`. Expected: FAIL on the plugin case and the Zod size.
- [ ] **Step 3: Implement:** `/* @__PURE__ */` before the `IRAN_PROVINCES.map` call of `PROVINCE_CODES`, and check that the built file keeps the mark; `import * as z from "zod"` in `zod/index.ts`. Read `dist/zod/index.d.ts`: the exported types are the same as before.
- [ ] **Step 4: Run** the suite and lint. Expected: PASS.
- [ ] **Step 5: Commit** `perf(persian): keep unused provinces and Zod parts out of bundles`

### Task 8: Documents, skill, changesets and the final check

**Files:**
- Modify: `packages/persian/README.md`, `docs/packages/CORE-PRIMITIVES.md` (section 2), `apps/docs/src/content/docs/packages/persian/{index,guides,optimization,playground}.mdx`, `apps/docs/examples/persian.ts`, `apps/docs/tests/persian-lab.test.mjs`, `skills/persian/SKILL.md`, `skills/persian/references/api-contract.md`, `skills/persian/evals/evals.json`
- Create: `.changeset/persian-number-text.md`, `.changeset/persian-number-output.md`, `.changeset/persian-date-text.md`, `.changeset/persian-search-keys.md`, `.changeset/persian-smaller-fixes.md`

- [ ] **Step 1: Add the playground test** in `persian-lab.test.mjs`: `evaluate("۱۲۵،۰۰۰", "IRR")` is `"۱۲۵٬۰۰۰ ریال"`; `evaluate("125,5", "IRR")` is `"Enter a whole number of rials."`; `evaluate("1404/07/02", "jalali")` is the ISO hint. `playgrounds/persian.ts` needs no change.
- [ ] **Step 2: Write the documents.** README, guides page and skill reference state the same facts:

  - Number text: the accepted separators, signs and marks; a tab or a line break between digits gives `null`; groups of three; `"125,5"`, `"0,125"` and an unfinished group are `null`; `"1,250"` is always 1250. An input that parses on each key shows no error for `null` until the field loses focus. `normalizeNumberText` for code that must not go through a float.
  - `formatNumber`: the sign of Persian output, `minimumIntegerDigits`, and `digits: "latin"` for text that a machine reads. `formatMoney` returns `null` on a display overflow.
  - `toValidDate`: ISO text only; for other text the caller parses and passes a `Date`.
  - `formatRelativeTime`: without `now` it reads the clock. A Server Component under Cache Components passes `now` from a cached or request-time value, or renders the label in a Client Component; otherwise `next build` stops with an unstable value error. Put this in the README caveats, the optimization page and the skill. `examples/persian.ts` passes `now`.
  - Caches: at most 50 time zones and 101 fraction lengths. A zone name from a request is safe to pass.
  - Search: the folding table of Task 5, زكاة as the known exception, and the rebuild steps: deploy the code that writes keys, save or recompute every stored key and external search index in bounded batches, check that none is old. Until then a query with one of these letters can miss old rows.
  - Landline forms. `./zod`: `import * as z from "zod"` in the application keeps the bundle small too.
  - The API and option tables get `normalizeNumberText` and `minimumIntegerDigits`; the import map of the skill gets `normalizeNumberText`, `escapeLikePattern`, `toSearchQuery` and `toSearchIndexText`, which it lacks today.
  - `evals.json`: one case for a typed `125,5` in a price input (refuse, do not strip the comma), one for the upgrade of stored search keys (rebuild before relying on results).

- [ ] **Step 3: Write the changesets.** Each names only `@nexload-sdk/persian`; the first four are `major`, the last is `minor`. Each break as a before/after table:

| File | Before | After |
| --- | --- | --- |
| number-text | `parseNumber("125,5")` 1255; `"1,2,3"` 123; `"12,34"` 1234; `"0,125"` 125; `"1  234"` 1234; `"125\n300"` 125300; `"1,"` 1; `parseMoney` alike; `formatNumber("125,5")` returns text | `null`; `formatNumber` throws `RangeError` |
| number-text | `parseNumber("۱۲۵،۰۰۰")` and `parseNumber("−5")` `null` | 125000 and -5; time grows linearly with the length |
| number-output | `formatNumber(-5)` `-۵`; `formatNumber(-0.4, { fractionDigits: 0 })` `-۰` | U+200E U+2212 `۵`; `۰`. Latin output keeps `-` |
| number-output | `formatMoney` throws on a display overflow or an unknown `displayUnit` | `null` |
| date-text | `toValidDate("5")`, `formatJalali("1404/07/02")`, RFC 1123 text: a date | `null`; `toJalali` and the period functions throw `RangeError`. Use `parseJalaliDate` for Jalali text, `new Date(text)` for other formats |
| search-keys | `toSearchKey("مؤسسه")` `مؤسسه`, `"آینه"` `آینه` | `موسسه`, `اینه`. Rebuild steps and the deploy order as in the README |

  `smaller-fixes`: `normalizeNumberText`, `minimumIntegerDigits`, landline forms, province lookup, the bounded zone cache and fewer lookups, bundle sizes.

- [ ] **Step 4: Check the documents.** `heavy pnpm exec turbo run build --concurrency=2 --filter='./packages/**' --filter='./tools/*'`, then `node scripts/skills/check.mjs`, `pnpm -C apps/docs content:examples` and `node --test apps/docs/tests/persian-lab.test.mjs`. Expected: PASS. Run every new README example once against `dist`. `content:api` reports a stale persian page until the merge regenerates it; `git status --short` shows no generated file.
- [ ] **Step 5: Final run.** `heavy pnpm exec turbo run test lint --filter=@nexload-sdk/persian --concurrency=2`; once `heavy pnpm exec turbo run test --filter=@nexload-sdk/payload-fields --filter=@nexload-sdk/payment --filter=@nexload-sdk/sms --concurrency=2`; `heavy node --test --experimental-test-coverage test/*.test.mjs` in `packages/persian`. Expected: PASS, and at least 90 % of lines (99 % before this plan). A failure in a package of another unit is reported, not repaired there.
- [ ] **Step 6: Commit** `docs(persian): describe the next major` and `chore(changeset): add the persian migration notes`. Put the table "API for other units" in the final report under `apiForOtherUnits`.
