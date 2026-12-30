# persian — Optimization

Production choices for @nexload-sdk/persian.

**Topic:** optimization
**Package:** `@nexload-sdk/persian` v1.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/persian/optimization/
## Keep currency units explicit

Use integer amounts and specify IRR or IRT. `parseMoney` rejects decimal strings and unsafe integers.

## Check the calendar boundary

Supported Jalali years run from 1 to 3176. Conversion functions can throw a RangeError outside this range.

## Plan money conversion rounding

When a display-unit conversion is not divisible, `formatMoney` keeps the source unit unless a rounding mode is supplied. `convertMoney` throws without rounding.

## Give a relative time its clock

`formatRelativeTime` without `now` reads the clock. In a Next.js application with Cache Components, `next build` stops with an "unstable value" error when a prerendered component does this. Choose where the time comes from:

* **At request time:** wait for the request, then pass `now`. Render the component inside `<Suspense>`.
* **From a cached value:** read the time in a function with `"use cache"` and pass it as `now`. The label is then as old as the cache entry.
* **In the browser:** set the label in an effect of a Client Component, and render fixed text before that, such as `formatJalali(date)`. The server and the browser then render the same text first.

A Client Component that calls `formatRelativeTime(date)` while it renders needs `<Suspense>` around it, because Next.js prerenders it too. The server can also render it at request time, and the browser reads its own clock again at hydration. If the label changed in between, for example from 5 to 6 minutes, React reports a text mismatch. Pass `now` from the server as a prop, or use the effect.

The form for request time:

```tsx
import { connection } from "next/server";
import { formatRelativeTime } from "@nexload-sdk/persian/relative";

export async function PostedAt({ date }: { date: string }) {
  await connection();

  return <time dateTime={date}>{formatRelativeTime(date, { now: new Date() })}</time>;
}
```

No other function of the package reads the clock.

## Rely on the bounded caches

The package keeps `Intl` formatters for at most 50 time zones and 101 fraction lengths. An unknown time zone is not kept. You can pass a zone name from a request without a list of your own, and you need no formatter cache around these functions.

## Keep the bundle small

Import from the subpaths or from the root; a bundler leaves out the tables of banks and provinces when nothing uses them. For `./zod`, write `import * as z from "zod"` in your own code if you bundle with esbuild: one `import { z } from "zod"` keeps all of Zod.

## Rebuild search keys after an upgrade

Stored output of `toSearchKey` and `toSearchIndexText` belongs to one major version. See the [rebuild steps](../guides/#rebuild-stored-search-keys).

## Provide timezone data

Timezone conversion in `./date` and `./relative` requires host `Intl` timezone data. The package supports Node.js, Bun, Edge, and browsers.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/persian/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/persian/src/index.ts). · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/persian/SKILL.md).
