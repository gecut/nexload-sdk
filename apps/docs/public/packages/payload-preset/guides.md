# Production Guides & Recipes

Options, merge rules, ordering, and logging for the Payload preset.

**Topic:** guides
**Package:** `@nexload-sdk/payload-preset` v2.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-preset/guides/
## Options

| Option | Default | Behavior |
| --- | --- | --- |
| `persian` | `true` | Persian admin defaults; set `false` to disable. |
| `logger` | `true` | Bridge SDK options when `config.logger` is unset; set `false` to disable. |
| `afterCommit` | `true` | Installs `afterCommitPlugin()` from `@nexload-sdk/payload-hooks`. Give an object to pass its options, such as `logger`; set `false` to disable. |
| `fields` | `{}` | Options for `payloadFieldsPlugin`; set `false` to disable. |
| `audit` | `{}` | Options for `auditPlugin`; set `false` to disable. |

The preset returns its plugins in this order: Persian, logger bridge, after-commit, fields, audit. `payloadFieldsPlugin` runs at order 900 and `auditPlugin` at 1000. Ordinary host plugins run first, so their collections are available to both. The preset does not add, remove, or change collection fields. Define them with [Payload Schema](/nexload-sdk/packages/payload-schema/) and [Payload Fields](/nexload-sdk/packages/payload-fields/).

## Persian merge rules

The Persian plugin preserves host languages, fallback language, and default timezone. It adds Persian translations if absent, defaults the fallback to `fa`, and adds `Asia/Tehran` to supported timezones. It sets RTL only on existing `fa` locale objects without an explicit RTL value. It never creates localization or adds locales.

## Logger bridge

Call `configureLogger()` before `buildConfig()`. When `config.logger` is unset, the plugin uses the options form from `getPayloadLoggerConfig()`; Payload creates its own Pino logger from those options. Payload writes JSON in development unless `configureLogger({ destination })` supplies a stream. Rebuild the Payload config after forced SDK reconfiguration. See the [logger API](/nexload-sdk/packages/logger/api/).

## After-commit behaviour

With `afterCommit` enabled (the default), three things work on the exact commit of each database transaction:

* `auditPlugin` writes `payload.document.created`, `payload.document.updated`, `payload.document.deleted` and `payload.global.updated` after the commit. A write that rolls back produces no entry.
* [`@nexload-sdk/payload-revalidate`](/nexload-sdk/packages/payload-revalidate/) sends each batch on commit, with no polling and no 5-second cap.
* Your own hooks can call `runAfterCommit(req, key, fn)` from `@nexload-sdk/payload-hooks`.

The plugin installs when Payload creates its database adapter, so scripts and migrations that start Payload with `disableOnInit` have it too. The first-listed plugin gives the logger, so the one of the preset stays in use when a plugin listed later installs `afterCommitPlugin()` again. See [when a callback runs](/nexload-sdk/packages/payload-hooks/guides/#when-a-callback-runs).

```ts
import logger from "@nexload-sdk/logger";
import { nexloadPreset } from "@nexload-sdk/payload-preset";

const plugins = nexloadPreset({
  afterCommit: { logger: logger.child({ module: "cms" }) }, // needs `error` and `warn`
  audit: { skipDrafts: true }, // no entry for each autosave
});
```

Set `afterCommit: false` to go back to immediate audit entries and the revalidate polling fallback. Callbacks live in process memory: an entry or a callback is lost if the process stops between the commit and the callback.

## Audit boundaries

Audit reads are off by default; auth is on. Updates of globals are audited too; `audit: { globals: false }` turns that off. The implicit default users collection is created after plugins run and is not audited: declare it explicitly. Read and auth entries are always written immediately. Write entries are written after commit unless `afterCommit` is `false`, in which case they are emitted before the commit and may describe rolled-back changes. See [Payload Hooks](/nexload-sdk/packages/payload-hooks/) for options and events.

The `getPayloadLoggerConfig()` bridge maps the SDK `success` threshold to Payload `warn`. Payload’s logger has no `success()` method.
