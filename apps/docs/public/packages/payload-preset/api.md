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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-preset/src/index.ts#L34)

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

### `AfterCommitPluginOptions`

```ts
type AfterCommitPluginOptions = { logger?: AfterCommitLogger };
```

**Exported from:** `@nexload-sdk/payload-preset`

Public type exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L21)

### `AuditOperation`

```ts
type AuditOperation = "create" | "update" | "delete" | "read" | "auth";
```

**Exported from:** `@nexload-sdk/payload-preset`

Public type exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-entries.ts#L1)

### `AuditPluginOptions`

```ts
type AuditPluginOptions = {
  collections?: "all" | string[];
  exclude?: string[];
  /** The globals whose updates are logged, when `operations` has `update`. Default: `"all"`. */
  globals?: "all" | string[] | false;
  operations?: AuditOperation[];
  /**
   * Leaves out updates that save a draft over a draft, such as autosaves. Default: `false`.
   *
   * A new document, a publish, a draft over a published document, a restored version and a move into or out of the trash
   * are still logged. An unpublish that follows draft saves is left out too, because Payload gives its hooks the same
   * arguments. So is the first draft of a global that was never saved, which Payload reads as a draft.
   */
  skipDrafts?: boolean;
  logger?: Pick<Logger, "info">;
};
```

**Exported from:** `@nexload-sdk/payload-preset`

Public type exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L33)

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
   * written after commit. Give an object to pass options, such as `logger`, to the plugin.
   * Set to `false` to leave it out.
   */
  afterCommit?: boolean | AfterCommitPluginOptions
};
```

**Exported from:** `@nexload-sdk/payload-preset`

Public type exported by @nexload-sdk/payload-preset.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-preset/src/index.ts#L20)

## Exported Factories Summary

`nexloadPreset(options?: NexloadPresetOptions): Plugin[]` returns the enabled plugins. Options: `persian`, `logger`, `afterCommit`, `fields`, `audit`; each accepts `false` to leave that plugin out. `afterCommit`, `fields` and `audit` also accept the options of their plugin. `persianPlugin()` and `payloadLoggerPlugin()` are also available separately. The package re-exports `AfterCommitPluginOptions`, `AuditOperation` and `AuditPluginOptions`, and exports `NexloadPresetOptions`.

Import `payloadFieldsPlugin` from `@nexload-sdk/payload-fields`, and `auditPlugin` and `afterCommitPlugin` from `@nexload-sdk/payload-hooks`. This package is ESM only and intended for Node.js Payload configuration.

## Compatibility

| Package or runtime | Supported range |
| --- | --- |
| Node.js | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
| `payload`, `@payloadcms/translations`, `@payloadcms/ui` | `>=3.95.0 <4.0.0` |
| `react`, `react-dom` | `~19.0.9 \|\| ~19.1.10 \|\| ~19.2.9 \|\| ^19.3.1` |
