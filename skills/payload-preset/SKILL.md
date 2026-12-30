---
name: payload-preset
description: "Use when configuring or reviewing Payload config with @nexload-sdk/payload-preset: Persian admin defaults, logger bridge, the afterCommit option, field hooks, or audit logging. Decides preset versus standalone plugins, validates options and plugin order, or migrates from logOperation. Field schemas: payload-schema-use; one field: payload-fields."
metadata:
  package: "@nexload-sdk/payload-preset"
  audience: consumer
---

# Payload Preset

## Purpose

Compose top-level Payload CMS configuration—Persian admin defaults, `@nexload-sdk/logger` bridge, semantic field hooks, after-commit callbacks, and structured audit logging of collections and globals—safely, cohesively, and non-invasively.

## Trigger boundary

- Use when configuring or reviewing `payload.config.ts` using `nexloadPreset()`.
- Use when deciding between `nexloadPreset()` and individual standalone plugins (`persianPlugin`, `payloadLoggerPlugin`, `payloadFieldsPlugin`, `auditPlugin`).
- Use when tuning preset options (`persian`, `logger`, `afterCommit`, `fields`, `audit`) or configuring audit targeting (`collections`, `exclude`, `globals`, `operations`, `skipDrafts`).
- Use when auditing collection lifecycle events (create, update, delete, auth, read) with `auditPlugin`.
- Use when migrating from deprecated per-collection `logOperation` hooks to `auditPlugin`.
- Do not use for defining canonical field schemas and Zod contracts (use `payload-schema`).
- Do not use for implementing single semantic field factories such as integer money or Jalali datepickers (use `payload-fields`).
- Do not use for custom REST/SDK operation endpoints (use `payload-operations`).
- Do not use for general application logging outside Payload configuration (use `logger`).

## Source of truth

Outside the nexload-sdk repository the `packages/` paths in this skill do not exist. Read the installed package instead: `node_modules/@nexload-sdk/payload-preset/`, using its `README.md` for behavior and its `dist/**/*.d.ts` for the exported API. Other `@nexload-sdk/*` packages cited by source path map to their own folder under `node_modules/@nexload-sdk/`. Use the `packages/` paths only when working inside nexload-sdk itself.

Treat package implementations as authoritative:
- `packages/payload-preset/src/index.ts`: `nexloadPreset`, options, defaults.
- `packages/payload-preset/src/persian.ts`: Persian language, RTL, Tehran timezone resolution.
- `packages/payload-preset/src/logger.ts`: Payload logger bridge attachment.
- `packages/payload-hooks/src/audit-plugin.ts`, `src/audit-entries.ts`: Auditing of collections and globals, event schemas, plugin order 1000.
- `packages/payload-hooks/src/after-commit.ts`: `afterCommitPlugin`, `runAfterCommit`, `isAfterCommitInstalled`, `flushAfterCommit`, `transactionValue`.
- `packages/logger/src/config.ts`: `getPayloadLoggerConfig()`, pino bridge options.

## Required inspection

1. Read `packages/payload-preset/README.md` and `packages/payload-preset/src/index.ts`.
2. Read `packages/payload-hooks/README.md` and `packages/payload-hooks/src/audit-plugin.ts`.
3. Inspect the consuming `payload.config.ts`, specifically `plugins`, `collections`, `i18n`, `localization`, and `admin.timezones`.

## Decision flow

```
1. Setup Scope?
   ├── Standard Nexload Payload app   ──► Use nexloadPreset(options)
   └── Targeted / custom composition  ──► Use individual standalone plugins:
                                          - persianPlugin() and payloadLoggerPlugin() from @nexload-sdk/payload-preset
                                          - afterCommitPlugin() from @nexload-sdk/payload-hooks
                                          - payloadFieldsPlugin(options) from @nexload-sdk/payload-fields
                                          - auditPlugin(options) from @nexload-sdk/payload-hooks

2. Preset Options & Defaults:
   ├── persian: true (default)         ──► fa translations, fallbackLanguage: "fa", rtl on fa locale, Asia/Tehran
   ├── logger: true (default)          ──► Bridges @nexload-sdk/logger options if config.logger unset
   ├── afterCommit: true (default)     ──► Installs afterCommitPlugin(): audit write entries and payload-revalidate
   │                                       batches run exactly on commit; runAfterCommit() works in app hooks.
   │                                       An object passes options: { logger } with error and warn.
   │                                       Set false only to restore immediate audit entries and revalidate polling.
   ├── fields: {} (default)            ──► Runs payloadFieldsPlugin (order: 900)
   └── audit: {} (default)             ──► Runs auditPlugin (order: 1000)

3. Audit Operations Selection:
   ├── Default: ["create", "update", "delete", "auth"]
   ├── Globals: updates are logged by default. globals: false turns them off; a list names them.
   ├── Autosaves: one entry each. skipDrafts: true leaves out drafts that are saved over drafts.
   ├── Read auditing ("read"): OFF by default. Enable only when strict read compliance required.
   └── Auth auditing ("auth"): ON by default. Audits login, password reset, and reset requests on auth collections.

4. Plugin Placement:
   └── Host plugins may be listed ANYWHERE in plugins array (before or after preset).
       Preset returns: persian, logger, afterCommit, fields, audit. fields runs at order 900 and audit at 1000;
       host plugins run earlier (default order 0).
```

The preset package exports only `nexloadPreset`, `persianPlugin`, `payloadLoggerPlugin`, and the types `NexloadPresetOptions`, `AfterCommitPluginOptions`, `AuditOperation`, and `AuditPluginOptions`.

## Invariants and Guarantees

- **Never touches collection fields:** `nexloadPreset` and `auditPlugin` modify top-level configuration and the hooks of collections and globals only. They never add, remove, or modify collection `fields`. Field definitions belong strictly to `payload-schema` and `payload-fields`.
- **Never adds locales / creates localization:** `persianPlugin` only modifies existing localization if the host application already configured `config.localization`. It never creates a localization config or adds a locale code when unset.
- **Merge, never overwrite:** Host configuration is respected. Existing `i18n.supportedLanguages` are preserved; existing `fallbackLanguage` is preserved; existing `admin.timezones.defaultTimezone` is kept; host `config.logger` is kept if already set.
- **Audit log-only:** Audit hooks record structured events and swallow logging errors. They never alter documents, mutate input arguments, break operations, or throw exceptions.
- **Reads off by default:** Read operations (`find`, `findByID`) are disabled by default. When enabled, `find` logs a single summary with document `count` once per request, never individual documents or IDs.
- **Auth on by default:** Login, password reset, and password reset requests are audited on auth collections by default.
- **Zero credential or payload leakage:** Audit hooks never log request bodies, passwords, tokens, API keys, or user emails (even on password reset requests).

## Caveats

- **Implicit default `users` collection is not audited:** Payload automatically generates a fallback `users` collection if no users collection is declared in `config.collections`. `auditPlugin` iterates over declared `config.collections`. If a collection is not explicitly in `config.collections`, it will not receive audit hooks. Always declare the `users` collection explicitly.
- **Write events and transactions:** With `afterCommit` enabled (default), `payload.document.created`, `payload.document.updated`, `payload.document.deleted` and `payload.global.updated` are written after the transaction commits, and a rolled-back write produces no entry. They appear after the operation's other log lines. An entry is lost if the process stops between the commit and the callback. With `afterCommit: false`, write events are emitted inside the transaction before commit and can describe a change that rolled back. Read and auth entries are always immediate.
- **Callbacks and the save:** a save waits for each `runAfterCommit` callback without `{ background: true }`, and a Postgres transaction that writes sends `select 1` before its `COMMIT`. Use `payload-hooks` for these choices.
- **Peer dependencies:** The preset needs `@payloadcms/ui`, `react` and `react-dom` (the fields plugin registers admin components), plus `payload` and `@payloadcms/translations`.
- **`configureLogger()` timing:** `configureLogger()` must be called at application startup before `buildConfig()` runs, so the logger options are set when Payload initializes.
- **Logger bridge behavior:** Uses the options form `getPayloadLoggerConfig()`. Payload constructs its own Pino 9 logger instance; it has no `success()` method (the SDK `success` threshold maps to `warn`). In development, Payload writes JSON unless an explicit `destination` stream is provided in `configureLogger()`.
- **Runtime constraints:** ESM only, Node.js / Payload configuration runtime only.

## Review checklist for consumer payload.config.ts

1. Is `configureLogger()` called at startup before `buildConfig()`?
2. Is `nexloadPreset()` added to `plugins`?
3. Are all collections that need auditing (including the auth `users` collection) explicitly listed in `collections`?
4. Are collection `fields` untouched by presets and plugins, and managed by semantic factories or schema compilations?
5. Is read auditing kept off unless specifically required by compliance mandates?
6. Is `afterCommit` left enabled? If it is `false`, is the reason recorded, and does the project accept audit entries for rolled-back writes and the 5000 ms revalidate cap?
7. Are deprecated `logOperation` hooks removed and replaced by `auditPlugin`?

## Migration Note: logOperation to auditPlugin

`logOperation` is `@deprecated`.

### Before (manual per-collection hooks)
```ts
// DEPRECATED:
import { logOperation } from "@nexload-sdk/payload-hooks";

export const Posts = {
  slug: "posts",
  hooks: {
    afterChange: [logOperation("afterChange")],
    afterDelete: [logOperation("afterDelete")],
  },
  fields: [...],
};
```

### After (declarative top-level plugin)
```ts
import { nexloadPreset } from "@nexload-sdk/payload-preset";

export default buildConfig({
  collections: [Posts, Users],
  plugins: [
    ...nexloadPreset(), // automatically attaches afterChange, afterDelete, and auth afterOperation hooks
  ],
});
```

## Reference routing

- Read [API contract](references/api-contract.md) for exported signatures from `payload-preset`, `payload-hooks`, and the logger bridge.
- Read [Audit events](references/audit-events.md) for event names, log levels, entry schemas, and redaction rules.

## Verification

Run the test suite across affected packages:
```bash
pnpm exec turbo run test lint --filter=@nexload-sdk/payload-hooks --filter=@nexload-sdk/payload-preset
pnpm -C packages/payload-preset exec tsc --noEmit -p tsconfig.json
```
