# Overview & Quick Start

Persian and Iranian utilities.

**Topic:** overview
**Package:** `@nexload-sdk/persian` v1.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/persian/
**Package:** `@nexload-sdk/persian`

**Workspace version:** `1.2.0`

Zero-dependency Persian and Iranian utilities: digits, text, mobile, national code, bank, money, Jalali dates.

[npm](https://www.npmjs.com/package/@nexload-sdk/persian) · [Source](https://github.com/gecut/nexload-sdk/tree/main/packages/persian)

Normalize input and format output with explicit units and time zones.

```ts
import { normalizeIranMobile } from "@nexload-sdk/persian/mobile";
import { money, formatMoney } from "@nexload-sdk/persian/money";
import { formatJalali } from "@nexload-sdk/persian/date";

const mobile = normalizeIranMobile("۰۹۱۲۳۴۵۶۷۸۹");
const price = formatMoney(money(12500, "IRR"));
const date = formatJalali("2024-03-20T12:00:00+03:30");
```

## Installation

```bash
pnpm add @nexload-sdk/persian
```

For the optional `./zod` subpath, install `zod` separately.

## Compatibility

| Runtime | Requirements |
|---|---|
| Node.js | 22.12 or later |
| Bun, Edge, browser | `Intl` timezone data for dates |
| Zod subpath | Zod 4.6 or later, below 5, installed separately |

The core has no runtime dependencies.

## When to use

* Read a number or an amount that a person types, and refuse text that is not one number.
* Normalize and validate Iranian identifiers and bank details.
* Format money with explicit units and Jalali dates in a chosen timezone.
* Search Persian text and look up provinces.

See [guides](./guides/) and the [API inventory](./api/).

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)

[Playground](./playground/)
