# API Reference & Compatibility

Public after-commit, transaction and audit exports.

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L41)

### `auditPlugin`

```ts
auditPlugin(options?: AuditPluginOptions) => Plugin
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public function exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L228)

### `flushAfterCommit`

```ts
flushAfterCommit(payload: Payload, { timeoutMs }?: FlushAfterCommitOptions) => Promise<boolean>
```

**Exported from:** `@nexload-sdk/payload-hooks`

Waits for the callbacks that have started and for those that they start. Gives true when all of them settled and false
when some still run at the deadline. It does not wait for a transaction that has not committed, except that a callback
whose request is still beginning its transaction counts until the transaction has its ID.

Call it before `payload.destroy()`. A callback that calls it waits for itself until the deadline.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L108)

### `isAfterCommitInstalled`

```ts
isAfterCommitInstalled(payload: Payload) => boolean
```

**Exported from:** `@nexload-sdk/payload-hooks`

Returns true from the moment Payload creates its database adapter with `afterCommitPlugin()` in the config, which is
before it connects and before any `onInit`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L74)

### `runAfterCommit`

```ts
runAfterCommit(req: PayloadRequest, key: AfterCommitKey, fn: AfterCommitCallback, options?: RunAfterCommitOptions) => void
```

**Exported from:** `@nexload-sdk/payload-hooks`

Runs `fn` after the transaction of `req` commits, and not at all when it does not. Without a transaction `fn` runs in
the next microtask. A later registration with the same key in the same transaction replaces the earlier one.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L92)

### `transactionValue`

```ts
transactionValue<T extends object>(req: PayloadRequest, key: AfterCommitKey, create: () => T) => T | undefined
```

**Exported from:** `@nexload-sdk/payload-hooks`

One value per key for as long as the transaction of `req` is open, for example a list that all documents of the
transaction add to. `create` makes it on the first call. Undefined when there is no open transaction for what the
caller wrote, which includes the time while its COMMIT is sent and its callbacks run.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L126)

### `withTransaction`

```ts
withTransaction<T>(req: PayloadRequest, work: () => Promise<T>) => Promise<T>
```

**Exported from:** `@nexload-sdk/payload-hooks`

Runs `work` in the transaction of `req` and opens one when there is none. The call that opened the transaction waits
for the calls that joined it, then commits, and rolls back when `work` throws. It rejects when the data was not saved,
also when `work` caught the error that ended the transaction.

A joined call rejects when the transaction ended before its `work` finished. It does not wait for the one that opened
the transaction, so it can resolve for data that this one rolls back later.

Rejects at once, without running `work`, when the transaction of `req` has already ended, as in an after-commit
callback that uses the request of the commit. A callback that is bound to another async context, for example with
`AsyncResource.bind`, is not recognised and waits for ever, so use a new request there.

Without adapter transactions it only runs `work`.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/with-transaction.ts#L23)

## Constants

### `AUDIT_PLUGIN_ORDER`

```ts
AUDIT_PLUGIN_ORDER: 1000
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public constant exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L50)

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

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/registry.ts#L7)

### `AfterCommitKey`

```ts
type AfterCommitKey = string | symbol;
```

**Exported from:** `@nexload-sdk/payload-hooks`

Names a callback or value inside one transaction. A string is the same key wherever it is used. A symbol belongs to
the code that created it, so two copies of a package never replace each other's callback.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/registry.ts#L12)

### `AfterCommitPluginOptions`

```ts
type AfterCommitPluginOptions = { logger?: AfterCommitLogger };
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L21)

### `AuditOperation`

```ts
type AuditOperation = "create" | "update" | "delete" | "read" | "auth";
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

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

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/audit-plugin.ts#L33)

### `FlushAfterCommitOptions`

```ts
type FlushAfterCommitOptions = {
  /** How long to wait, in milliseconds. Default: `10_000`. */
  timeoutMs?: number;
};
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/after-commit.ts#L22)

### `RunAfterCommitOptions`

```ts
type RunAfterCommitOptions = {
  /**
   * Starts the callback after the commit and does not hold up the save. At most 100 run in the background for one
   * Payload instance; above that the commit waits for the callback. Default: `false`.
   */
  background?: boolean;
};
```

**Exported from:** `@nexload-sdk/payload-hooks`

Public type exported by @nexload-sdk/payload-hooks.

[Source](https://github.com/gecut/nexload-sdk/blob/main/packages/payload-hooks/src/registry.ts#L13)

## Exported Factories Summary

| Export | Result |
| --- | --- |
| `afterCommitPlugin(options?: AfterCommitPluginOptions): Plugin` | Makes the Payload instance accept callbacks. `logger` needs `error` and `warn`. |
| `runAfterCommit(req, key: AfterCommitKey, fn: AfterCommitCallback, options?: RunAfterCommitOptions): void` | Runs `fn` after the commit. `key` is a string or a symbol; `background` defaults to `false`. |
| `transactionValue<T extends object>(req, key: AfterCommitKey, create: () => T): T \| undefined` | One object per key for as long as the transaction is open. |
| `flushAfterCommit(payload, { timeoutMs }?): Promise<boolean>` | Waits for running callbacks, `10_000` ms by default. `false` when some still run at the deadline. |
| `isAfterCommitInstalled(payload): boolean` | `true` from the moment that Payload creates its database adapter with the plugin in the config. |
| `withTransaction<T>(req, work: () => Promise<T>): Promise<T>` | Saves the writes of `work` together. The call that opened the transaction rejects when they were not saved. |
| `auditPlugin(options?: AuditPluginOptions): Plugin` | Attaches audit hooks at order `AUDIT_PLUGIN_ORDER`, which is `1000`. |
| `logOperation(hookType)` | Deprecated; see the [migration guide](../guides/#migrate-from-logoperation). |

`AuditOperation` is `"create" | "update" | "delete" | "read" | "auth"`.

## Compatibility

| Package or runtime | Supported range |
| --- | --- |
| Node.js | `^22.23.5 \|\| ^24.22.3 \|\| >=26.13.1` |
| `payload` | `>=3.95.0 <4.0.0` |

ESM only. `require()` also loads the package on these Node versions.
