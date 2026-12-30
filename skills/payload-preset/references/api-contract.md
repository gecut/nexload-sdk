# API Contract

## `@nexload-sdk/payload-preset`

```ts
import type { Plugin } from "payload";
import type { PayloadFieldsPluginOptions } from "@nexload-sdk/payload-fields";
import type { AfterCommitPluginOptions, AuditPluginOptions } from "@nexload-sdk/payload-hooks";

export type { AfterCommitPluginOptions, AuditOperation, AuditPluginOptions } from "@nexload-sdk/payload-hooks";

export type NexloadPresetOptions = {
  persian?: boolean;
  afterCommit?: boolean | AfterCommitPluginOptions; // default true: installs afterCommitPlugin()
  fields?: false | PayloadFieldsPluginOptions;
  audit?: false | AuditPluginOptions;
  logger?: boolean;
};

export function nexloadPreset(options?: NexloadPresetOptions): Plugin[];
export function persianPlugin(): Plugin;
export function payloadLoggerPlugin(): Plugin;
```

### Preset Plugins and Execution Order

| Plugin | Origin | Order | Slug | Description |
| --- | --- | --- | --- | --- |
| `persianPlugin()` | `@nexload-sdk/payload-preset` | Default (0) | unset | Injects Persian i18n, fallback language `fa`, RTL on `fa` locale objects, Tehran timezone defaults. |
| `payloadLoggerPlugin()` | `@nexload-sdk/payload-preset` | Default (0) | unset | Bridges `@nexload-sdk/logger` config to Payload if `config.logger` is unset. |
| `afterCommitPlugin()` | `@nexload-sdk/payload-hooks` | Default (0) | unset | Wraps `config.db.init`, so it installs on the database adapter when Payload creates it. With it, `runAfterCommit` callbacks, audit write entries and payload-revalidate batches run after the commit. Left out with `afterCommit: false`. |
| `payloadFieldsPlugin(options)` | `@nexload-sdk/payload-fields` | 900 (`PAYLOAD_FIELDS_PLUGIN_ORDER`) | `nexload-fields` | Registers string-money conversion in `beforeOperation` and slug generator endpoints. |
| `auditPlugin(options)` | `@nexload-sdk/payload-hooks` | 1000 (`AUDIT_PLUGIN_ORDER`) | `nexload-audit` | Attaches `afterChange`, `afterDelete`, and `afterOperation` audit logging hooks to collections and `afterChange` to globals. |

Because `payloadFieldsPlugin` runs at order 900 and `auditPlugin` runs at order 1000, collections registered by host plugins (which run at default order 0 or earlier) are always present and processed, regardless of where host plugins appear in Payload's `plugins` array.

---

## `@nexload-sdk/payload-hooks`

```ts
import type { Payload, PayloadRequest, Plugin } from "payload";
import type { Logger } from "@nexload-sdk/logger";

export type AfterCommitCallback = () => void | Promise<void>;
export type AfterCommitKey = string | symbol;
export type AfterCommitPluginOptions = { logger?: Pick<Logger, "error" | "warn"> };
export type RunAfterCommitOptions = { background?: boolean }; // default false
export type FlushAfterCommitOptions = { timeoutMs?: number }; // default 10_000

export function afterCommitPlugin(options?: AfterCommitPluginOptions): Plugin;
export function isAfterCommitInstalled(payload: Payload): boolean;
export function runAfterCommit(
  req: PayloadRequest,
  key: AfterCommitKey,
  fn: AfterCommitCallback,
  options?: RunAfterCommitOptions,
): void;
export function flushAfterCommit(payload: Payload, options?: FlushAfterCommitOptions): Promise<boolean>;
export function transactionValue<T extends object>(
  req: PayloadRequest,
  key: AfterCommitKey,
  create: () => T,
): T | undefined;
export function withTransaction<T>(req: PayloadRequest, work: () => Promise<T>): Promise<T>;

export type AuditOperation = "create" | "update" | "delete" | "read" | "auth";

export type AuditPluginOptions = {
  collections?: "all" | string[];
  exclude?: string[];
  globals?: "all" | string[] | false; // default "all"
  operations?: AuditOperation[];
  skipDrafts?: boolean; // default false
  logger?: Pick<Logger, "info">;
};

export const AUDIT_PLUGIN_ORDER: 1000;

export function auditPlugin(options?: AuditPluginOptions): Plugin;

type HookType = "beforeChange" | "afterChange" | "afterDelete" | "afterRead";

type HookReturnType<T extends HookType> =
  T extends "beforeChange" ? CollectionBeforeChangeHook :
  T extends "afterChange" ? CollectionAfterChangeHook :
  T extends "afterDelete" ? CollectionAfterDeleteHook :
  T extends "afterRead" ? CollectionAfterReadHook :
  never;

/** @deprecated Use auditPlugin instead. */
export const logOperation: <
  THookType extends HookType,
  TReturn extends HookReturnType<THookType>
>(
  hookType: THookType
) => TReturn;
```

---

## Logger Bridge (`@nexload-sdk/logger`)

```ts
import type pino from "pino";

type PayloadLoggerConfig = {
  options: pino.LoggerOptions;
  destination?: { write(line: string): void };
};

export function getPayloadLoggerConfig(): PayloadLoggerConfig;
export function configureLogger(options: LoggerOptions): Logger;
```

- Call `configureLogger()` before `buildConfig()`.
- If `config.logger` is unset, `payloadLoggerPlugin()` sets `config.logger = getPayloadLoggerConfig()`.
- Payload creates its own Pino 9 logger from `options` and `destination`.
- The bridge maps SDK `success` log level threshold to Pino `warn` (Pino has no native `success` level).
- Output is JSON in development unless an explicit `destination` stream is supplied in `configureLogger()`.
