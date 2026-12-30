import type { Linter } from "eslint";

import { defineConfig } from "eslint/config";

import { baseConfig } from "./base.js";

export const payloadConfig: Linter.Config[] = defineConfig(
  ...baseConfig,
  {
    name: "nexload/payload",
    rules: {
      // In Payload collection/field configurations, certain dynamic schemas and properties are required
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
);

export default payloadConfig;
