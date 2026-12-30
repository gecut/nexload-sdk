# Shared Workspace Tooling

This document covers internal tooling packages located in `tools/*` that standardize building, linting, and type-checking across all packages in the `nexload-sdk` monorepo, and that test the packages together.

---

## 1. `@nexload-sdk/bundler`

### Overview
- **Location:** `tools/bundler`, private. Full reference: [`tools/bundler/README.md`](../../tools/bundler/README.md).
- **Role:** builds every package of the workspace.
- **Technology:** `esbuild` for the code, and the `tsc` of the package itself for the declarations.

### Output
- **Code:** ESM only, for `es2022`, one file for each entry with source maps: `dist/index.js`, `dist/payload/index.js`.
- **Shared code:** what several entries use goes to a chunk below `dist/internal/`, so two entries share one module state.
- **Types:** `dist/**/*.d.ts` without declaration maps. The build fails when the compiler reports an error, and when a declaration imports a relative path without an extension, because that does not resolve under NodeNext.
- **Repeatable:** the banner holds the name and version, no time. Two builds of one source are byte-identical.

### `esbuild.config.mjs` of a package

```javascript
import { buildPackage } from "@nexload-sdk/bundler";

await buildPackage({
  entryPoints: ["src/index.ts", "src/payload/index.ts"],
  esbuild: { platform: "neutral" },
});
```

| Option | Default | Meaning |
| --- | --- | --- |
| `entryPoints` | required | Source files below `src`. Each one keeps its path in `outdir`. |
| `cwd` | `process.cwd()` | Folder of the package. |
| `outdir` | `"dist"` | Output folder, removed first. |
| `esbuild` | `{}` | `esbuild` options that replace the defaults of the main build. |
| `extraBuilds` | `[]` | More `esbuild` builds after the main one, for example a browser entry. |
| `copy` | `{}` | Files to copy: source path to path inside `outdir`. |

`dependencies` and `peerDependencies` stay external; `devDependencies` are bundled. An entry that starts with `"use client"` keeps the directive.

---

## 2. `@nexload-sdk/eslint-config`

### Overview
- **Location:** `tools/eslint-config`
- **Role:** Shared linting rules enforcing consistent style, clean imports, and preventing common runtime errors.
- **Standard:** ESLint 10 flat config with `typescript-eslint` 8. Peer `eslint ^10.4.0`, Node `^22.13.0 || >=24`.

### Enforced Invariants:
- No unused variables (`@typescript-eslint/no-unused-vars`) and no `any` (`@typescript-eslint/no-explicit-any`).
- No console call, `console.warn` and `console.error` included (`no-console`).
- No floating promises. `test()`, `it()`, `describe()` and `suite()` of `node:test` are accepted.
- File names in kebab case (`unicorn/filename-case`), sorted imports (`perfectionist/*`).
- React presets: `@eslint-react/*`, `react-hooks/*` and the two rules `nexload-jsx/no-duplicate-props` and `nexload-jsx/no-string-refs`. There are no `react/*` rules.

`nexloadConfig` takes `react`, `next`, `payload`, `node`, `doctrine`, `files`, `ignores` and `rules`. `node` combines with every other option, and `files` limits the presets and `rules`.

### Doctrine (opt-in)

The `nexload-way` doctrine rules (file roles, import boundaries, size limits) are off by default and are never enabled for this repository's own packages. Enable them in a consumer project:

```js
import { nexloadConfig } from "@nexload-sdk/eslint-config";

export default nexloadConfig({ doctrine: true });
```

- `doctrineConfig` is exported from `@nexload-sdk/eslint-config` and from the `@nexload-sdk/eslint-config/doctrine` subpath, for custom flat configs.
- The `nexload-doctrine` bin ships with the package:

  ```bash
  pnpm exec nexload-doctrine names <path...>              # check file names
  pnpm exec nexload-doctrine suggest <path> --kind <role> # print the doctrine file name and export symbol
  pnpm exec nexload-doctrine verify [--base <ref>]        # name check + ESLint on changed files, then enola check
  ```

  `verify` prints `<tool>: not run (<reason>)` for a missing ESLint or enola, and `eslint: failed (eslint exit <n>)` (exit `1`) when an installed ESLint crashes.
- The `nexload-way` skill ships inside the package at `node_modules/@nexload-sdk/eslint-config/skills/nexload-way/`. Install it with `npx skills add gecut/nexload-sdk --skill nexload-way`.
- To move a legacy project, follow [Migrate a Project to the nexload Way](https://gecut.github.io/nexload-sdk/standards/nexload-way-migration/).

---

## 3. `@nexload-sdk/typescript-config`

### Overview
- **Location:** `tools/typescript-config`
- **Role:** Canonical base TypeScript compiler options shared via `extends` in package `tsconfig.json` files.

### Base Presets:
- `base.json`: common flags (`strict`, `noUncheckedIndexedAccess`, `target: ES2022`, `moduleResolution: Bundler`, `skipLibCheck`). Sets no path.
- `node.json`: Node.js packages and services, with `types: ["node"]`.
- `react.json`: React 19 component packages, declarations only.
- `next.json`, `vite.json`: applications, no output.

### TypeScript versions and paths
- The presets need TypeScript 5.5 or later. The repository compiles with 6.0.3, and the presets are tested with 5.9.3 too.
- `node.json` and `react.json` set `rootDir` to `src` and `outDir` to `dist` of the project that extends them. A project that also includes files outside `src` sets its own `rootDir`, for example `"."` together with `"noEmit": true`.
- TypeScript 6 loads no `@types` package on its own. With `base.json`, `react.json` and `vite.json` the project names its `types` itself.

---

## 4. `@nexload-sdk/lifecycle`

### Overview
- **Location:** `tools/lifecycle`, private, tests only. Nothing depends on it, so it adds no dependency cycle.
- **Role:** runs the built packages together, as an API process and a CMS process do: health manager, `sms` worker, `payload-operations` clients, revalidator and after-commit callbacks on Payload with SQLite.
- **Growth:** 240 rounds of work leave no listener, timer, socket, object or memory behind.
- **Shutdown:** the order of [Shutdown order](../architecture/SHUTDOWN.md) ends within its limits, and the process then ends by itself, also when the provider, the web app or the CMS does not answer. The API half also runs on Bun when the `bun` command is there.

```bash
pnpm exec turbo run test:sqlite --filter=@nexload-sdk/lifecycle
```
