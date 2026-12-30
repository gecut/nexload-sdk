# API Reference & Compatibility

Public preset exports and runtime constraints.

**Topic:** api
**Package:** `@nexload-sdk/payload-preset` v1.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-preset/api/
The inventory is generated from the package source exports.

## Functions

### `nexloadPreset`

```ts
nexloadPreset(options?: NexloadPresetOptions) => Plugin[]
```

**Exported from:** `@nexload-sdk/payload-preset`

Public function exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-preset/src/index.ts#L29)

### `payloadLoggerPlugin`

```ts
payloadLoggerPlugin() => Plugin
```

**Exported from:** `@nexload-sdk/payload-preset`

Public function exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-preset/src/logger.ts#L5)

### `persianPlugin`

```ts
persianPlugin() => Plugin
```

**Exported from:** `@nexload-sdk/payload-preset`

Public function exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-preset/src/persian.ts#L91)

## Types

### `AuditOperation`

```ts
type AuditOperation = "create" | "update" | "delete" | "read" | "auth";
```

**Exported from:** `@nexload-sdk/payload-preset`

Public type exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L16)

### `AuditPluginOptions`

```ts
type AuditPluginOptions = {
  collections?: "all" | string[];
  exclude?: string[];
  operations?: AuditOperation[];
  logger?: Pick<Logger, "info">;
};
```

**Exported from:** `@nexload-sdk/payload-preset`

Public type exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L18)

### `NexloadPresetOptions`

```ts
type NexloadPresetOptions = {
  persian?: boolean
  fields?: false | PayloadFieldsPluginOptions
  audit?: false | AuditPluginOptions
  logger?: boolean
  /**
   * Installs `afterCommitPlugin()` from `@nexload-sdk/payload-hooks` (default `true`).
   * It enables `runAfterCommit`, commit-exact revalidation batches and audit entries
   * written after commit. Set to `false` to leave it out.
   */
  afterCommit?: boolean
};
```

**Exported from:** `@nexload-sdk/payload-preset`

Public type exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-preset/src/index.ts#L16)

## Exported Factories Summary

`nexloadPreset(options?: NexloadPresetOptions): Plugin[]` returns the enabled plugins. Options: `persian`, `logger`, `afterCommit`, `fields`, `audit`; each accepts `false` to leave that plugin out. `persianPlugin()` and `payloadLoggerPlugin()` are also available separately. The package re-exports `AuditOperation` and `AuditPluginOptions`, and exports `NexloadPresetOptions`.

Import `payloadFieldsPlugin` from `@nexload-sdk/payload-fields`, and `auditPlugin` and `afterCommitPlugin` from `@nexload-sdk/payload-hooks`. This package is ESM only and intended for Node.js Payload configuration.

## Compatibility

| Package or runtime | Supported range |
| --- | --- |
| Node.js | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
| `payload`, `@payloadcms/translations`, `@payloadcms/ui` | `>=3.95.0 <4.0.0` |
| `react`, `react-dom` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
