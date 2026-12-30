import type { Linter } from "eslint";

import nextPlugin from "@next/eslint-plugin-next";
import eslintConfigPrettier from "eslint-config-prettier";
import { defineConfig } from "eslint/config";

import { reactConfig } from "./react.js";

export const nextJsConfig: Linter.Config[] = defineConfig(
  ...reactConfig,
  {
    name: "nexload/nextjs",
    plugins: {
      "@next/next": nextPlugin,
    },
    rules: {
      ...nextPlugin.configs["core-web-vitals"].rules,
    },
  },
  eslintConfigPrettier,
);

export default nextJsConfig;
