# logger — Optimization

Production choices for @nexload-sdk/logger.

**Topic:** optimization
**Package:** `@nexload-sdk/logger` v6.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/logger/optimization/
## Cost of a line

Microseconds for one call, the best of six runs, in production mode with a destination that drops the line. The machine was a shared cloud server at 2.3 GHz, so compare the columns and not the absolute values. "v5.1.0" is the version before this major.

| Call | Node.js 22.24, v5.1.0 | Node.js 22.24, now | Bun 1.4, v5.1.0 | Bun 1.4, now |
|---|---:|---:|---:|---:|
| Message only | 1.8 | 1.1 | 1.2 | 0.6 |
| 9 flat fields | 11.3 | 2.5 | 12.4 | 1.8 |
| 9 flat fields in `withLogContext` | 12.1 | 2.7 | 13.5 | 2.2 |
| Sensitive keys at two levels | 5.5 | 2.1 | 5.5 | 1.5 |
| A class instance with `toJSON` | 5.9 | 3.3 | 5.7 | 2.5 |
| `err` with a cause | 6.5 | 3.0 | 5.7 | 1.4 |
| Disabled level | 0.02 | 0.01 | 0.01 | 0.01 |
| New child, then a disabled level | 1.3 | 0.2 | 1.5 | 0.3 |
| New child, then `info` | 14.0 | 3.9 | 14.3 | 4.1 |
| 9 flat fields, own paths with a wildcard | 12.6 | 4.3 | 12.5 | 4.0 |
| A raw Node.js request under `req` | 86 | 78 | 55 | 49 |
| An instance, own path through its getter | 6.3 | 10.1 | 6.3 | 10.0 |

To measure on your hardware, run this in a clone of the repository:

```bash
pnpm exec turbo run build --filter=@nexload-sdk/logger
node packages/logger/bench/log-line.mjs
bun packages/logger/bench/log-line.mjs
```

What follows from the numbers:

* **Leave log calls for a disabled level in the code.** They read no field. Use `isLevelEnabled` only if building the fields is expensive.
* **Log chosen fields of a request.** The whole request costs about 30 times a line with nine fields, and it also shows its raw headers.
* **Keep the paths of your own few and named**, see below.

## Extend redaction for deeper objects

The defaults cover keys at the top level and one level below it. The package censors them itself, without a copy of each value. Add a path for a sensitive field deeper in the object. Pino censors these paths:

* A path with a name, such as `customer.address.zip` or `users[*].phone`, adds almost nothing to a line without this field.
* A path into a list, such as `users[*].phone`, costs under a microsecond for each plain object, and about two microseconds for each instance with `toJSON`. Log the count or the IDs of a long list.
* A path that starts with a wildcard, such as `*.iban`, makes pino copy every value of every line.
* In the browser and Edge build, a path that goes into a `Map`, `FormData`, `Headers` or `Set` copies its entries, up to 1000, for each line. A default key in one of the first three does the same. Without them the logger does not read the entries.
* A path that goes through a getter of a class instance costs several microseconds more for each line with this instance. Log plain fields there.
* Do not pass `DEFAULT_REDACT_PATHS` with `replaceDefaults: true`. Pino then censors the defaults with its slow wildcard paths.

## Configure once

Call `configureLogger()` at startup, not inside a request or a render: the logger keeps the async context of that call to read the clock. A subsequent call without `force: true` keeps the existing configuration.

## Respect browser and Edge behavior

Browser and Edge builds use Pino browser output. A production browser bundle starts at `info` and writes no stacks, if the bundler replaces `process.env.NODE_ENV`. `withLogContext` is pass-through, and `pretty` and `destination` do not configure a server stream.

## Rebuild Payload configuration after replacement

A forced logger reconfiguration requires rebuilding Payload configuration created with `getPayloadLoggerConfig()` to pick up the change.

## Read the active service

`getLoggerService()` copies nothing, so it is cheap enough for every line. `getPayloadLoggerConfig()` copies the whole configuration. Use it only to configure Payload.

## Sources

[Package guidance](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/README.md) · [Implementation](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/src/index.ts) · [Benchmark](https://github.com/gecut/nexload-sdk/blob/main/packages/logger/bench/log-line.mjs) · [Matching skill](https://github.com/gecut/nexload-sdk/blob/main/skills/logger/SKILL.md).
