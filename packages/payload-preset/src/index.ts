import type { Plugin } from "payload";

import type { PayloadFieldsPluginOptions } from "@nexload-sdk/payload-fields";
import type { AuditPluginOptions } from "@nexload-sdk/payload-hooks";

import { payloadFieldsPlugin } from "@nexload-sdk/payload-fields";
import { afterCommitPlugin, auditPlugin } from "@nexload-sdk/payload-hooks";

import { payloadLoggerPlugin } from "./logger.js";
import { persianPlugin } from "./persian.js";

export { payloadLoggerPlugin } from "./logger.js";
export { persianPlugin } from "./persian.js";
export type { AuditOperation, AuditPluginOptions } from "@nexload-sdk/payload-hooks";

export type NexloadPresetOptions = {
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

export function nexloadPreset (options: NexloadPresetOptions = {}): Plugin[] {
  const plugins: Plugin[] = [];

  if (options.persian !== false) plugins.push(persianPlugin());
  if (options.logger !== false) plugins.push(payloadLoggerPlugin());
  if (options.afterCommit !== false) plugins.push(afterCommitPlugin());
  if (options.fields !== false) plugins.push(payloadFieldsPlugin(options.fields));
  if (options.audit !== false) plugins.push(auditPlugin(options.audit));

  return plugins;
}
