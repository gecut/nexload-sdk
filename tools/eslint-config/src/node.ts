import type { Linter } from "eslint";

import { defineConfig } from "eslint/config";
import globals from "globals";

import { baseConfig } from "./base.js";

/** Only the globals of Node, to add to another preset. */
export const nodeGlobalsConfig: Linter.Config = {
  name: "nexload/node",
  languageOptions: {
    globals: {
      ...globals.node,
      ...globals.builtin,
    },
  },
};

export const nodeConfig: Linter.Config[] = defineConfig(
  ...baseConfig,
  nodeGlobalsConfig,
);

export default nodeConfig;
