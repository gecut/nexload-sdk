# Configuration Guides & Recipes

Monorepo project references, overriding compiler options safely, and library declaration builds.

**Topic:** guides
**Package:** `@nexload-sdk/typescript-config` v6.0.0
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/typescript-config/guides/
## Monorepo Setup with Project References

In high-performance monorepos (Turborepo or pnpm workspaces), use a root orchestrator configuration and extend specific presets in each workspace package.

### 1. Root `tsconfig.json`

The root configuration acts as the solution orchestrator without compiling files directly:

```json title="tsconfig.json"
{
  "files": [],
  "references": [
    { "path": "packages/core" },
    { "path": "packages/ui" },
    { "path": "apps/web" }
  ]
}
```

### 2. Workspace Package `tsconfig.json`

Inside individual packages, point `extends` to the preset matching that package's runtime archetype:

```json title="packages/core/tsconfig.json"
{
  "extends": "@nexload-sdk/typescript-config/node.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist",
    "composite": true
  },
  "include": ["src/**/*"]
}
```

***

## Paths and TypeScript 6

The paths of a preset belong to the project that extends it, through `${configDir}`. This needs TypeScript 5.5 or later; the presets are tested with 5.9.3 and 6.0.3.

`node.json` and `react.json` set `rootDir` to `src` and `outDir` to `dist` of the project. A project that also includes files outside `src`, for example tests, sets its own `rootDir`:

```json title="tsconfig.json"
{
  "extends": "@nexload-sdk/typescript-config/node.json",
  "include": ["src", "test"],
  "compilerOptions": {
    "noEmit": true,
    "rootDir": "."
  }
}
```

`base.json` sets no path. Under TypeScript 6, a project that extends it and writes files sets its own `rootDir`.

TypeScript 6 loads no `@types` package on its own. A project that extends `base.json`, `react.json` or `vite.json` and uses `process` or `node:fs` sets `"types": ["node"]`. `node.json` sets it already.

Payload looks for `payload.config` upwards from `rootDir`. When it finds none, `payload generate:types` does not end, and a development boot of Payload starts that command. In a test that boots Payload without a config file, set `typescript: { autoGenerate: false }` in the Payload config.

***

## Overriding Compiler Options Safely

Presets are designed to be composable. When overriding options in your local `tsconfig.json`, follow these guidelines:

### Safe to Customize

* **`rootDir` and `outDir`**: Configure directory output paths according to your build tool (esbuild, tsup, tsc).
* **`declaration` and `declarationMap`**: On in `base.json`. Turn `declarationMap` off when the package does not ship its `src`.
* **`paths`**: Add path aliases (e.g., `~/*` or `@/*`) if required by your framework bundler. Write the targets relative to the `tsconfig.json`, for example `"@/*": ["./src/*"]`; TypeScript 6 deprecates `baseUrl`.

### Never Weaken

* **`strict`**: Do not disable `strict: false`. Narrow types explicitly at trust boundaries instead.
* **`moduleDetection`**: Keep `"force"` to guarantee proper module scoping in all environments.
* **`forceConsistentCasingInFileNames`**: Never disable; required to prevent cross-OS deployment failures.

***

## Migrating from Legacy `tsconfig.json`

If upgrading an existing codebase with many loose types or legacy CommonJS options:

1. **Update Dependencies**: Install `typescript@~6.0.3` and `@nexload-sdk/typescript-config`.
2. **Replace `extends`**: Replace local compiler flags with `"extends": "@nexload-sdk/typescript-config/<target>.json"`.
3. **Run Typecheck**: Run `pnpm tsc --noEmit` to surface type discrepancies.
4. **Fix Module Imports**: Ensure all relative imports use modern ESM file extensions (`.js` in import paths when targeting `NodeNext`).
5. **Resolve Strictness Issues**: Add explicit return types on recursive functions and eliminate switch statement fallthroughs.
