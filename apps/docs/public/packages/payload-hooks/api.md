# API Reference & Compatibility

Public audit plugin and legacy hook exports.

**Topic:** api
**Package:** `@nexload-sdk/payload-hooks` v3.2.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/payload-hooks/api/
The inventory is generated from the package source exports.

## Functions

### `afterCommitPlugin`

```ts
afterCommitPlugin(options?: AfterCommitPluginOptions) => Plugin
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public function exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L158)

### `auditPlugin`

```ts
auditPlugin(options?: AuditPluginOptions) => Plugin
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public function exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L326)

### `isAfterCommitInstalled`

```ts
isAfterCommitInstalled(payload: Payload) => boolean
```

**Exported from:** `@nexload-sdk/payload-hooks`

Returns true once `afterCommitPlugin()` has run `onInit` for this Payload instance.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L171)

### `runAfterCommit`

```ts
runAfterCommit(req: PayloadRequest, key: string, fn: AfterCommitCallback) => void
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public function exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L175)

## Constants

### `AUDIT_PLUGIN_ORDER`

```ts
AUDIT_PLUGIN_ORDER: 1000
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public constant exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L25)

### `logOperation`

```ts
logOperation<THookType extends HookType, TReturn extends HookReturnType<THookType>>(hookType: THookType) => TReturn
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public constant exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/log-operation.ts#L23)

## Types

### `AfterCommitCallback`

```ts
type AfterCommitCallback = () => void | Promise<void>;
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L7)

### `AfterCommitPluginOptions`

```ts
type AfterCommitPluginOptions = { logger?: Pick<Logger, "error"> };
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L8)

### `AuditOperation`

```ts
type AuditOperation = "create" | "update" | "delete" | "read" | "auth";
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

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

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L18)

## Exported Factories Summary

`auditPlugin(options?: AuditPluginOptions): Plugin` attaches audit hooks. `AUDIT_PLUGIN_ORDER` is `1000`. `AuditOperation` is `"create" | "update" | "delete" | "read" | "auth"`. `afterCommitPlugin(options?: AfterCommitPluginOptions): Plugin` wraps transaction lifecycle for `runAfterCommit(req: PayloadRequest, key: string, fn: AfterCommitCallback): void`. `isAfterCommitInstalled(payload): boolean` returns `true` after `afterCommitPlugin()` ran `onInit` for that Payload instance; use it to choose commit-exact behaviour without a throw. `logOperation` is deprecated; see the [migration guide](../guides/).

## Compatibility

| Package or runtime | Supported range |
| --- | --- |
| Node.js | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
| `payload` | `>=3.95.0 <4.0.0` |

ESM only. `require()` also loads the package on these Node versions.
