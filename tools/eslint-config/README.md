# @nexload-sdk/eslint-config

Authoritative, modern ESLint 10 Flat Configurations for the Nexload SDK monorepo and ecosystem.

Needs `eslint` `^10.4.0`, TypeScript 6.0 or earlier, and Node `^22.13.0 || >=24`.

## Features

- **ESLint 10 Flat Config Native**: Presets and factory are plain flat configs, composed with `defineConfig`.
- **`projectService` Integration**: Type-aware linting powered by `typescript-eslint` v8 without fragile manual `tsconfig.json` paths.
- **Enforced Kebab-Case**: Complete repository file naming enforcement via `eslint-plugin-unicorn`.
- **Deterministic Imports**: Automated, natural alphabetical import/export grouping with zero resolver lag via `eslint-plugin-perfectionist`.
- **Type Boundaries**: Strict zero-`any` policy and inline `import type` enforcement (`@typescript-eslint/consistent-type-imports`).
- **Semantic Spacing**: Intentional line padding between statement phases (`@stylistic/padding-line-between-statements`) without fighting Prettier.
- **Zero Prettier Conflicts**: Prettier compatibility (`eslint-config-prettier`) cleanly terminates every preset.
- **Modular Presets & Factory**: Tailored configs for Base, Node, React 19, Next.js, and Payload CMS.

## Usage

### 1. Using the Universal Factory (Recommended)

In `eslint.config.mjs`:

```js
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig({
  // options: node, react, next, payload, doctrine, files, ignores, rules
});
```

For a React UI library:

```js
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig({
  react: true,
});
```

For Next.js:

```js
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig({
  next: true,
});
```

`node: true` adds the globals of Node.js and combines with every other option, for example for the config files of a Next.js app:

```js
export default nexloadConfig({ next: true, node: true });
```

For Payload CMS:

```js
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig({
  payload: true,
});
```

With custom rules or ignores:

```js
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig(
  { react: true },
  {
    rules: {
      // package-specific overrides
    },
  }
);
```

To limit the presets to a part of the project, name the files. The `rules` option follows `files`. Ignores stay global, and the configs after the options keep their own `files`:

```js
export default nexloadConfig({
  node: true,
  files: ["src/**"],
  ignores: ["generated/**"],
  rules: { "no-alert": "error" },
});
```

### 2. Using Composable Presets Directly

```js
import { base, react, node, nextjs, payload } from "@nexload-sdk/eslint-config";

export default [
  ...base,
  ...react,
];
```

`nodeGlobalsConfig` holds only the globals of Node.js, to add to another preset.

## Rules to know

- `no-console` reports every console call, `console.warn` and `console.error` included. Use a logger, or turn the rule off for scripts.
- `@typescript-eslint/no-floating-promises` accepts `test()`, `it()`, `describe()` and `suite()` of `node:test`.
- `unicorn/filename-case` checks the name of a file, not the names of its folders.
- The React presets use [`@eslint-react/eslint-plugin`](https://www.eslint-react.xyz), `eslint-plugin-react-hooks` and two rules of this package: `nexload-jsx/no-duplicate-props` and `nexload-jsx/no-string-refs`. They have no `react/*` rules: a disable comment or an override that still names one is an error (`Definition for rule … was not found`, or `Could not find plugin "react"`). The [guide](https://gecut.github.io/nexload-sdk/packages/eslint-config/guides/#react-rules) lists the old and new names.

## Doctrine (opt-in)

Enable the `nexload-way` doctrine rules (file roles, import boundaries, size limits). Off by default.

```js
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig({ doctrine: true });
```

`doctrineConfig` is also exported (and at `@nexload-sdk/eslint-config/doctrine`) for custom flat configs. The `nexload-doctrine` bin offers:

```bash
pnpm exec nexload-doctrine names <path...>
pnpm exec nexload-doctrine suggest <path> --kind <role>
pnpm exec nexload-doctrine verify [--base <ref>]
```

`suggest` prints a `<verb><What>` symbol hint for verb-named roles (`util`, `service`, Payload `before-*` / `after-*` hooks) and exits `2` for a junk-drawer name (`utils`, `helpers`, `common`); split that file by responsibility first. `verify` prints `<tool>: not run (<reason>)` for a missing ESLint or enola, and `eslint: failed (eslint exit <n>)` (exit `1`) when an installed ESLint crashes. A file-name finding from both the name check and `nexload/file-role` is counted once. A file that is deleted in the working tree is left out. The skill ships at `node_modules/@nexload-sdk/eslint-config/skills/nexload-way/`; install it with `npx skills add gecut/nexload-sdk --skill nexload-way`. To move a whole legacy project, see [Migrate a Project to the nexload Way](https://gecut.github.io/nexload-sdk/standards/nexload-way-migration/).

## Available Subpath Exports

- `@nexload-sdk/eslint-config`
- `@nexload-sdk/eslint-config/base`
- `@nexload-sdk/eslint-config/node`
- `@nexload-sdk/eslint-config/react`
- `@nexload-sdk/eslint-config/nextjs`
- `@nexload-sdk/eslint-config/payload`
- `@nexload-sdk/eslint-config/doctrine`
