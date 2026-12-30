import type { Linter } from "eslint";

import { defineConfig } from "eslint/config";

import { baseConfig } from "./base.js";
import { doctrineConfig } from "./doctrine/config.js";
import { nextJsConfig } from "./nextjs.js";
import { nodeGlobalsConfig } from "./node.js";
import { payloadConfig } from "./payload.js";
import { reactConfig } from "./react.js";

export interface NexloadConfigOptions {
  /** Include React 19 rules and jsx parser options */
  react?: boolean;
  /** Include Next.js core web vitals and next-specific rules */
  next?: boolean;
  /** Opt in to the nexload doctrine rules (file roles, import boundaries, size). Default false */
  doctrine?: boolean;
  /** Add Node.js and builtin globals, also next to `react`, `next` or `payload` */
  node?: boolean;
  /** Include Payload CMS specific adjustments */
  payload?: boolean;
  /** Custom rule overrides */
  rules?: Linter.RulesRecord;
  /** Additional global ignores */
  ignores?: string[];
  /**
   * Limit the composed presets and `rules` to these file patterns. Ignores stay
   * global, and the configs passed after the options keep their own `files`.
   */
  files?: string[];
}

/**
 * Universal Nexload Flat Config Factory
 * Easily compose the exact ESLint configuration needed for any package or application.
 */
export function nexloadConfig(
  options: NexloadConfigOptions = {},
  ...userConfigs: (Linter.Config | Linter.Config[])[]
): Linter.Config[] {
  const configs: Linter.Config[] = [];

  if (options.next) {
    configs.push(...nextJsConfig);
  } else if (options.react) {
    configs.push(...reactConfig);
  } else {
    configs.push(...baseConfig);
  }

  if (options.node) {
    configs.push(nodeGlobalsConfig);
  }

  if (options.payload) {
    configs.push(...payloadConfig);
  }

  if (options.doctrine) {
    configs.push(...doctrineConfig);
  }

  if (options.ignores && options.ignores.length > 0) {
    configs.push({
      name: "nexload/user-ignores",
      ignores: options.ignores,
    });
  }

  if (options.rules) {
    configs.push({
      name: "nexload/user-rules",
      rules: options.rules,
    });
  }

  // `extends` narrows each preset config to `files` and leaves global ignores as they are.
  const composed: Linter.Config[] =
    options.files && options.files.length > 0
      ? defineConfig({
          name: "nexload/files",
          files: options.files,
          extends: configs,
        })
      : configs;

  return defineConfig(composed, ...userConfigs);
}

export default nexloadConfig;
