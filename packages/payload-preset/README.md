# @nexload-sdk/payload-preset

**Composed Payload CMS preset for Persian admin defaults, SDK logger bridging, field hooks, and audit logging.**

[![npm version](https://img.shields.io/npm/v/@nexload-sdk/payload-preset)](https://www.npmjs.com/package/@nexload-sdk/payload-preset)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![Module: ESM](https://img.shields.io/badge/module-ESM-green.svg)
![Runtime: Node | Payload 3](https://img.shields.io/badge/runtime-Node%20%7C%20Payload%203-lightgrey.svg)

## Table of contents

- [Overview](#overview)
- [Philosophy](#philosophy)
- [Install](#install)
- [Quick start](#quick-start)
- [Usage](#usage)
- [API](#api)
- [Configuration](#configuration)
- [Runtime and compatibility](#runtime-and-compatibility)
- [Caveats](#caveats)
- [Related packages](#related-packages)
- [Agent skills](#agent-skills)
- [License](#license)

## Overview

`@nexload-sdk/payload-preset` bundles five Nexload Payload plugins behind a single `nexloadPreset()` call: `persianPlugin()`, `payloadLoggerPlugin()`, `afterCommitPlugin()`, `payloadFieldsPlugin()`, and `auditPlugin()`. It solves repetitive top-level `buildConfig()` wiring across Payload CMS projects targeting Persian/Iranian setups. It is for Payload 3 server configurations running on Node.js.

What it is not:

- Not a collection or field schema generator (use `@nexload-sdk/payload-fields` and `@nexload-sdk/payload-schema`).
- Not an admin branding or font package; set `admin.components.graphics.Logo`, `Icon`, and fonts in your host app.
- Not a localization enabler; `persianPlugin()` never adds `localization.locales` or enables document localization on its own.

## Philosophy

Audit logs identifiers and counts, not bodies, emails, or tokens; read auditing is off by default. `getPayloadLoggerConfig()` supplies SDK redaction, serializers, request context, formatting, and any explicit destination to Payload’s logger.

- **Merge, never overwrite:** `persianPlugin()` and `payloadLoggerPlugin()` preserve host-configured languages, timezones, and `config.logger`.
- **Top-level config only:** Plugins adjust `i18n`, `admin.timezones`, `logger`, existing `fa` locale objects (`rtl`), collection and global hooks, and add the `/payload-fields/generate-slug` endpoint without mutating field definitions.
- **Explicit plugin ordering:** `payloadFieldsPlugin` (`900`) and `auditPlugin` (`1000`) run after default-order plugins so collections added by other plugins are covered.

```mermaid
flowchart LR
  P["persianPlugin (i18n + Tehran TZ)"] --> L["payloadLoggerPlugin (config.logger)"]
  L --> C["afterCommitPlugin (config.db)"]
  C --> F["payloadFieldsPlugin (order: 900)"]
  F --> A["auditPlugin (order: 1000)"]
```

## Install

```bash
pnpm add @nexload-sdk/payload-preset payload @payloadcms/translations @payloadcms/ui react react-dom
# or
npm install @nexload-sdk/payload-preset payload @payloadcms/translations @payloadcms/ui react react-dom
# or
yarn add @nexload-sdk/payload-preset payload @payloadcms/translations @payloadcms/ui react react-dom
# or
bun add @nexload-sdk/payload-preset payload @payloadcms/translations @payloadcms/ui react react-dom
```

| Package | Range | Required / Optional |
| --- | --- | --- |
| `payload` | `>=3.95.0 <4.0.0` | Required |
| `@payloadcms/translations` | `>=3.95.0 <4.0.0` | Required |
| `@payloadcms/ui` | `>=3.95.0 <4.0.0` | Required (admin components of `payloadFieldsPlugin`) |
| `react` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | Required (admin components of `payloadFieldsPlugin`) |
| `react-dom` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` | Required (admin components of `payloadFieldsPlugin`) |

## Quick start

```ts
import { configureLogger } from "@nexload-sdk/logger";
import { nexloadPreset } from "@nexload-sdk/payload-preset";
import { buildConfig } from "payload";

configureLogger({ service: "shop-cms" }); // Must run before buildConfig()

export default buildConfig({
  // Add db, secret, and collections here.
  plugins: [...nexloadPreset()],
});
```

## Usage

### Customizing or disabling preset plugins

Pass `false` to disable any individual plugin, or pass options directly to `afterCommit`, `fields` or `audit`:

```ts
import logger from "@nexload-sdk/logger";
import { nexloadPreset } from "@nexload-sdk/payload-preset";

export const plugins = nexloadPreset({
  persian: true,
  logger: true,
  afterCommit: {
    logger: logger.child({ module: "cms" }), // receives the errors and warnings of the callbacks
  },
  fields: {
    generateSlugAccess: ({ req }) => Boolean(req.user),
  },
  audit: {
    operations: ["create", "update", "delete", "auth"],
  },
});
```

### Composing individual plugins

You can also import `persianPlugin` and `payloadLoggerPlugin` directly without `nexloadPreset()`:

```ts
import { payloadLoggerPlugin, persianPlugin } from "@nexload-sdk/payload-preset";

export const plugins = [persianPlugin(), payloadLoggerPlugin()];
```

### Admin branding and fonts (DIY)

- **Branding:** Set Payload's `admin.components.graphics.Logo` and `admin.components.graphics.Icon` to your own component paths in `buildConfig`.
- **Fonts:** Load your font in `app/(payload)/layout.tsx` and apply its class to the Payload layout in your host app.

## API

### Root entry (`@nexload-sdk/payload-preset`)

| Export | Kind | Summary |
| --- | --- | --- |
| `nexloadPreset` | `function` | Returns `Plugin[]` combining Persian, logger, after-commit, fields, and audit plugins |
| `persianPlugin` | `function` | Adds `fa` translation support, `Asia/Tehran` timezone, and `fa` RTL defaults |
| `payloadLoggerPlugin` | `function` | Applies `getPayloadLoggerConfig()` when `config.logger` is `undefined` |
| `NexloadPresetOptions` | `type` | Options object accepted by `nexloadPreset` |
| `AfterCommitPluginOptions` | `type` | Re-exported from `@nexload-sdk/payload-hooks` |
| `AuditOperation` | `type` | Re-exported from `@nexload-sdk/payload-hooks` |
| `AuditPluginOptions` | `type` | Re-exported from `@nexload-sdk/payload-hooks` |

## Configuration

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `persian` | `boolean` | `true` | Enables `persianPlugin()` |
| `logger` | `boolean` | `true` | Enables `payloadLoggerPlugin()` when `config.logger` is unset |
| `fields` | `false \| PayloadFieldsPluginOptions` | `{}` | Options for `payloadFieldsPlugin`, or `false` to disable |
| `audit` | `false \| AuditPluginOptions` | `{}` | Options for `auditPlugin`, or `false` to disable |
| `afterCommit` | `boolean \| AfterCommitPluginOptions` | `true` | Installs `afterCommitPlugin()` from `@nexload-sdk/payload-hooks`, with the options of an object; `false` leaves it out |

`auditPlugin` logs updates of globals as well as documents. Pass `audit: { globals: false }` to turn that off, or `audit: { skipDrafts: true }` to leave out autosaves.

`afterCommitPlugin()` is what makes `runAfterCommit` usable in app code, lets `@nexload-sdk/payload-revalidate` send batches exactly on commit, and makes `auditPlugin` write change and delete entries after the transaction commits. Pass `afterCommit: false` to opt out; then revalidation falls back to its bounded wait and audit entries are written immediately. The save waits for each callback without `{ background: true }`, and a Postgres transaction that writes costs one more round trip, for the check before the `COMMIT`. See the [table of outcomes](../payload-hooks/README.md#run-side-effects-after-commit). The plugin installs when Payload creates its database adapter, and has no `order`. When a plugin listed later also installs `afterCommitPlugin()`, the `logger` of the preset stays in use.

## Runtime and compatibility

- **Module format:** ESM-only (`type: "module"`).
- **Node.js:** `^22.23.5 || ^24.22.3 || >=26.13.1`.
- **Runtime:** Node.js Payload configuration only.
- **Payload version:** `payload`, `@payloadcms/translations` and `@payloadcms/ui` `>=3.95.0 <4.0.0`; `react` and `react-dom` `~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1`.

## Caveats

> [!WARNING]
> Call `configureLogger()` **before** `buildConfig()`. `payloadLoggerPlugin()` only forwards an explicit `destination` stream, so in development Payload writes JSON unless `configureLogger({ destination })` is provided. Payload's logger uses standard Pino levels and has no `success()` method; the SDK's `success` threshold maps to `warn`. Forced SDK reconfigurations require rebuilding the Payload config.

> [!WARNING]
> Payload creates its implicit default `users` auth collection after plugins run, so `auditPlugin` cannot target it. Declare your auth collection explicitly to audit auth and write events, and note that without `afterCommitPlugin()` (the preset installs it unless `afterCommit: false`) write hooks fire before transaction commit, so an audit entry may describe a change that was rolled back and did not persist (see [payload-hooks](../payload-hooks/README.md)).

> [!NOTE]
> `persianPlugin()` only sets `rtl: true` on existing `fa` locale objects that leave `rtl` undefined; string-array locales and existing `rtl` values are left untouched.

## Related packages

- [logger](../logger/README.md) — Global structured logger bridged by `payloadLoggerPlugin`
- [payload-fields](../payload-fields/README.md) — Field factories and `payloadFieldsPlugin` (`order: 900`)
- [payload-hooks](../payload-hooks/README.md) — `afterCommitPlugin`, and `auditPlugin` for collections and globals (`order: 1000`)
- [persian](../persian/README.md) — Provides `TEHRAN_TIME_ZONE`

## Agent skills

This package ships agent skills that match its version. After install they are at `node_modules/@nexload-sdk/payload-preset/skills/`:

- `payload-preset` — `skills/payload-preset/SKILL.md`

Point your coding agent at them from `AGENTS.md`, or install from the repository with `npx skills add gecut/nexload-sdk --skill <name>`.

## License

MIT
