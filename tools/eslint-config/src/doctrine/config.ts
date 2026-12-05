import type { Linter } from "eslint";

import tseslint from "typescript-eslint";

import { manifest } from "./manifest.js";
import { formatMessage } from "./message.js";
import { doctrinePlugin } from "./plugin.js";

const SRC_GLOB = "**/src/**/*.{ts,tsx}";

const SWITCH_SELECTOR = {
  message: formatMessage("PM-01"),
  selector: "SwitchStatement",
};

const DEFAULT_EXPORT_SELECTORS = [
  {
    message: formatMessage("NM-06"),
    selector: "ExportDefaultDeclaration",
  },
  {
    message: formatMessage("NM-06"),
    selector: "ExportSpecifier[exported.name='default']",
  },
  {
    message: formatMessage("NM-06"),
    selector: "ExportSpecifier[exported.value='default']",
  },
];

/** Opt-in nexload doctrine rules. Not enabled for this repository's own packages. */
export const doctrineConfig: Linter.Config[] = [
  {
    files: [SRC_GLOB],
    languageOptions: {
      parser: tseslint.parser as Linter.Parser,
    },
    name: "nexload/doctrine",
    plugins: { nexload: doctrinePlugin },
    rules: {
      "no-restricted-syntax": [
        "error",
        ...DEFAULT_EXPORT_SELECTORS,
        SWITCH_SELECTOR,
      ],
      "nexload/file-role": "error",
      "nexload/import-boundary": "error",
      "nexload/local-unit-size": "warn",
    },
  },
  {
    files: manifest.defaultExportAllowed.map((glob) => [SRC_GLOB, glob]),
    name: "nexload/doctrine-framework-mounts",
    rules: {
      "no-restricted-syntax": ["error", SWITCH_SELECTOR],
    },
  },
];
