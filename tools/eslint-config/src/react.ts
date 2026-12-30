import type { ESLint, Linter } from "eslint";

import eslintReactPlugin from "@eslint-react/eslint-plugin";
import eslintConfigPrettier from "eslint-config-prettier";
import reactHooksPlugin from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import globals from "globals";

import { baseConfig } from "./base.js";
import { jsxPlugin } from "./jsx-rules.js";

export const reactConfig: Linter.Config[] = defineConfig(
  ...baseConfig,
  {
    name: "nexload/react",
    files: ["**/*.{ts,tsx,js,jsx}"],
    plugins: {
      "@eslint-react": eslintReactPlugin,
      "nexload-jsx": jsxPlugin,
      // The plugin declares its `configs.flat` in a form that the ESLint types do not know.
      "react-hooks": reactHooksPlugin as unknown as ESLint.Plugin,
    },
    languageOptions: {
      globals: {
        ...globals.browser,
      },
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    rules: {
      ...reactHooksPlugin.configs.recommended.rules,
      "@eslint-react/no-missing-key": "error",
      "@eslint-react/no-direct-mutation-state": "error",
      "@eslint-react/no-nested-component-definitions": "error",
      "@eslint-react/no-component-will-mount": "error",
      "@eslint-react/no-component-will-receive-props": "error",
      "@eslint-react/no-component-will-update": "error",
      "@eslint-react/jsx-no-children-prop": "error",
      "@eslint-react/jsx-no-useless-fragment": "error",
      "@eslint-react/dom-no-dangerously-set-innerhtml-with-children": "error",
      "@eslint-react/dom-no-find-dom-node": "error",
      "@eslint-react/dom-no-hydrate": "error",
      "@eslint-react/dom-no-render": "error",
      "@eslint-react/dom-no-render-return-value": "error",
      "@eslint-react/dom-no-unknown-property": "error",
      "@eslint-react/dom-no-use-form-state": "error",
      "nexload-jsx/no-duplicate-props": "error",
      "nexload-jsx/no-string-refs": "error",
      "@stylistic/jsx-self-closing-comp": "error",
    },
  },
  eslintConfigPrettier,
);

export default reactConfig;
