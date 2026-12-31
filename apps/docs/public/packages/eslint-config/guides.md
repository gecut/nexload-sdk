# Configuration Guides & Recipes

Type-aware linting with projectService, customizing factory rules, and migrating from legacy .eslintrc.

**Topic:** guides
**Package:** `@nexload-sdk/eslint-config` v10.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/eslint-config/guides/
## Type-Aware Linting with `projectService`

`@nexload-sdk/eslint-config` uses `typescript-eslint` v8's `projectService: true` instead of static `project: "./tsconfig.json"` arrays. Type-aware rules are always on for TypeScript files; there is no option for them.

### Benefits of `projectService`

* **Dynamic Project Discovery**: Resolves `tsconfig.json` contexts automatically per file without parsing slow monolithic solution files.
* **Standalone Script Safety**: Standalone configuration scripts (`eslint.config.mjs`, `esbuild.config.mjs`) are automatically parsed without triggering type-information crashes.
* **Zero Configuration Boilerplate**: No need to maintain manual tsconfig path lists in your lint config.

```js title="eslint.config.mjs"
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig();
```

***

## Customizing Rules with `nexloadConfig`

The `nexloadConfig` factory takes presets, rules, ignores and `files` as options. More flat configs follow as further arguments:

```js title="eslint.config.mjs"
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig(
  {
    next: true,
    node: true, // Node.js globals for next.config.mjs and scripts
    ignores: ["public/static/**"],
    rules: {
      "no-alert": "error",
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    rules: {
      "no-console": "off",
    },
  },
);
```

`files` limits the presets and the `rules` option to a part of the project. Ignores stay global, and the configs after the options keep their own `files`:

```js title="eslint.config.mjs"
export default nexloadConfig({ node: true, files: ["src/**"], ignores: ["generated/**"] });
```

***

## React Rules

The React and Next.js presets use [`@eslint-react/eslint-plugin`](https://www.eslint-react.xyz), `eslint-plugin-react-hooks` and two rules of this package. `eslint-plugin-react` does not support ESLint 10 and is gone. ESLint reports a disable comment that still names a `react/*` rule as an error, and refuses a configuration that turns one on. Rename them:

| `eslint-plugin-react` | Now |
| --- | --- |
| `react/jsx-key` | `@eslint-react/no-missing-key` |
| `react/no-direct-mutation-state` | `@eslint-react/no-direct-mutation-state` |
| `react/no-unstable-nested-components` | `@eslint-react/no-nested-component-definitions` |
| `react/no-children-prop` | `@eslint-react/jsx-no-children-prop` |
| `react/jsx-no-useless-fragment` | `@eslint-react/jsx-no-useless-fragment` |
| `react/no-danger-with-children` | `@eslint-react/dom-no-dangerously-set-innerhtml-with-children` |
| `react/no-find-dom-node` | `@eslint-react/dom-no-find-dom-node` |
| `react/no-render-return-value` | `@eslint-react/dom-no-render-return-value` |
| `react/no-unknown-property` | `@eslint-react/dom-no-unknown-property` |
| `react/no-deprecated` | `@eslint-react/dom-no-render`, `dom-no-hydrate`, `dom-no-use-form-state`, `no-component-will-mount`, `no-component-will-receive-props`, `no-component-will-update` |
| `react/jsx-no-duplicate-props` | `nexload-jsx/no-duplicate-props` |
| `react/no-string-refs` | `nexload-jsx/no-string-refs` |
| `react/self-closing-comp` | `@stylistic/jsx-self-closing-comp` |
| `react/jsx-no-undef`, `react/jsx-uses-vars` | `no-undef` and `no-unused-vars`: ESLint 10 reads JSX names itself |
| `react/no-is-mounted`, `react/no-unescaped-entities` | dropped, no replacement |

***

## Prettier Integration & Zero Conflicts

Many teams experience conflicts between ESLint stylistic rules and Prettier. `@nexload-sdk/eslint-config` handles this deterministically:

1. **Semantic Padding Preserved**: `@stylistic/padding-line-between-statements` handles logical separation lines between statements and returns.
2. **Prettier Conflict Termination**: `eslint-config-prettier` is applied as the final configuration object in the flat config chain. It turns off all formatting rules that might fight Prettier (quotes, semicolons, indentations).
3. **Format Separation**: Use Prettier for syntax formatting (`prettier --write .`) and ESLint for structural, semantic, and type rules (`eslint --fix .`).

***

## Migrating from Legacy `.eslintrc.js`

To migrate a repository from ESLint 8 (`.eslintrc.*`) to `@nexload-sdk/eslint-config`:

### Step 1: Remove Deprecated Dependencies

```bash
pnpm remove eslint-plugin-import eslint-plugin-only-warn @typescript-eslint/parser @typescript-eslint/eslint-plugin
```

### Step 2: Delete Old Config & Ignore Files

Remove legacy files from the repository root:

* `.eslintrc.js`, `.eslintrc.json`, or `.eslintrc.yml`
* `.eslintignore` (migrated to `ignores` in flat config)

### Step 3: Create `eslint.config.mjs`

```js title="eslint.config.mjs"
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig({
  node: true, // or react, next, payload
});
```

### Step 4: Update Package Scripts

ESLint 10 lints JavaScript and TypeScript by default. Remove deprecated `--ext` flags from `package.json`:

```json title="package.json"
{
  "scripts": {
    "lint": "eslint .",
    "lint:fix": "eslint --fix ."
  }
}
```

### Step 5: Run Automated Fixes

```bash
pnpm lint:fix
```

This automatically sorts imports according to perfectionist groupings, normalizes statement spacing, and surfaces any remaining strictness errors.
