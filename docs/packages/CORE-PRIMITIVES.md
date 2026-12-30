# Core Primitives

This document covers the foundational runtime primitive in `nexload-sdk`: `@nexload-sdk/logger` in `packages/logger`.

Environment variables: `@nexload-sdk/env` is deprecated and removed from this repository. Validate environment variables with [`@t3-oss/env-core`](https://env.t3.gg/) or `@t3-oss/env-nextjs`.

---

## 1. `@nexload-sdk/logger`

- **Location:** `packages/logger`
- **Published Name:** `@nexload-sdk/logger`
- **Purpose:** Configure-once structured logging built on pino for Node, Bun, Edge and browser.

Configure with `configureLogger({ service })` at runtime startup and import the lazy `logger` proxy anywhere. Object-bound children follow later configuration. Levels are `trace`, `debug`, `info`, `success`, `warn`, `error`, and `fatal`. The package censors sensitive keys at the top level and one level deep, plus specific header and body paths, in fields, bindings and class instances. Pino censors only your own paths, which deeper keys need. Errors at the top level are serialized without query parameters and without their other properties. A log call never throws: a line that fails becomes `logger.write.failed`. A log call and `resolveTraceId` do not end a Next.js prerender with `cacheComponents`. `getLoggerService()` returns the active service. Node request context uses `withLogContext` and trace helpers; Edge and browser context is pass-through. Configuration is stored process-wide on `globalThis`, so every copy of the package in one process (loaded with `import` or `require()`, installed twice, or bundled separately) shares it. Tests use `captureLogs` for the shared logger and `createTestLogger` for an injected one, both from `@nexload-sdk/logger/testing`. See the [package README](../../packages/logger/README.md) for configuration, runtime limits, and migration.

For Payload's `config.logger`, call `configureLogger()` before `buildConfig()` and pass `getPayloadLoggerConfig()`. Payload creates its own logger with the SDK's options and any explicit destination. Pass the options on as a whole, because `hooks`, `onChild` and `formatters` hold the redaction. The `success` threshold maps to `warn`. Rebuild the Payload config after forced reconfiguration to apply the new settings.

```typescript
import { configureLogger, logger } from '@nexload-sdk/logger';

configureLogger({ service: 'api-server' });
logger.info({ event: 'app.lifecycle.started' }, 'Server started');
```

## 2. `@nexload-sdk/persian`

- **Location:** `packages/persian`
- **Published Name:** `@nexload-sdk/persian`
- **Purpose:** Isomorphic Persian and Iranian data normalization, validation and formatting.

```typescript
import { normalizeIranMobile } from "@nexload-sdk/persian/mobile";
const mobile = normalizeIranMobile("۰۹۱۲۳۴۵۶۷۸۹");
```

**Numbers.** `parseNumber`, `normalizeNumberText` (`./digits`) and `parseMoney` (`./money`) read one number in one pass. Group separators (`٬`, `,`, `،`, one space character) stand only between groups of three. `"125,5"`, `"0,125"`, an unfinished group, and a tab or a line break between digits give `null`. Negative Persian output of `formatNumber` starts with U+200E U+2212; `digits: "latin"` is for text that a machine reads.

**Dates.** Text is a date only in full ISO form. `formatRelativeTime` without `now` is the only clock read of the package: under Next.js Cache Components pass `now` from a cached or request-time value, or set the label in an effect of a Client Component.

**Memory.** `Intl` formatters are kept for at most 50 time zones and 101 fraction lengths.

**Search.** `@nexload-sdk/persian/text` (and the root entry) provides `toSearchKey`, `escapeLikePattern`, `toSearchQuery`, and `toSearchIndexText`. `toSearchQuery` normalizes, deduplicates, caps tokens (default `8`), and escapes `\`, `%`, `_` with `\`; the literal-wildcard guarantee applies to PostgreSQL (SQLite has no default `ESCAPE` character, so on SQLite a query containing `%`, `_` or `\` will not match when escaped; pass `{ escape: false }` there and accept that those characters then act as wildcards). `maxTokens` must be a positive integer or `toSearchQuery` throws a `TypeError`. Keys fold hamza and madda forms, `ۀ` and `ة`, and drop the kashida. A change of this folding is a breaking change: applications store the keys and must rebuild them.

See the [package README](../../packages/persian/README.md) for the number rules, the folding table, the rebuild steps, canonical forms and caveats.
