---
"@nexload-sdk/persian": minor
---

Add number helpers, accept more landline forms, and use less time, memory and bundle size.

- `normalizeNumberText(input)` in `./digits` returns the text of a number as ASCII with every written digit, or `null`. Use it when the value must not go through a float.
- `formatNumber` has the option `minimumIntegerDigits`: `formatNumber(5, { minimumIntegerDigits: 2 })` is `۰۵`.
- `validateIranLandline`, `normalizeIranLandline`, `isValidIranLandline` and `iranLandlineSchema` accept round brackets, dots and a bare `98`: `(021) 88888888`, `021.8888.8888`, `982188888888`.
- `findProvince` accepts everyday spellings such as `اذربایجان شرقی`, and no longer normalizes every province name on each call.
- The package keeps `Intl` formatters for at most 50 time zones, the ones used last. Before, each spelling of a zone name stayed in memory. A date asks the zone about half as often, and `formatRelativeTime` and `fractionDigits` do not build a formatter on each call.
- A bundle that uses one function from the root no longer holds the table of provinces, also when the bundler does not read `sideEffects`. A bundle with one schema of `./zod` goes from about 455 kB to 77 kB minified with esbuild. Write `import * as z from "zod"` in your own code too: with esbuild, one `import { z } from "zod"` keeps all of Zod.
- The documentation says how to give `formatRelativeTime` its time under Next.js Cache Components.
