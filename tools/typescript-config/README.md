# @nexload-sdk/typescript-config

Shared, authoritative TypeScript configuration presets for the Nexload SDK monorepo and ecosystem.

## Presets

- **`base.json`**: Strict shared foundation (`strict: true`, `noUncheckedIndexedAccess: true`, `target: ES2022`, `moduleResolution: Bundler`, `declaration: true`, `declarationMap: true`).
- **`node.json`**: For Node.js / Bun library packages and backend services.
- **`react.json`**: For React 19 UI component libraries (`jsx: react-jsx`, `emitDeclarationOnly: true`).
- **`next.json`**: For Next.js App Router applications (`jsx: preserve`, `plugins: [{ name: "next" }]`, `noEmit: true`).
- **`vite.json`**: For Vite-based client applications (`noEmit: true`, DOM lib enabled).

## Usage

In your package or app `tsconfig.json`:

```json
{
  "extends": "@nexload-sdk/typescript-config/node.json",
  "include": ["src/**/*.ts"],
  "compilerOptions": {
    "outDir": "dist"
  }
}
```

For a React UI library:

```json
{
  "extends": "@nexload-sdk/typescript-config/react.json",
  "include": ["src"],
  "compilerOptions": {
    "outDir": "dist"
  }
}
```

## Paths and TypeScript 6

The presets work with TypeScript 5.9 and 6.0. They need Node `>=22.12.0` and TypeScript 5.5 or later, because `include`, `exclude`, `rootDir` and `outDir` use `${configDir}`: every path belongs to the project that extends the preset.

- `node.json` and `react.json` set `rootDir` to `src` and `outDir` to `dist`. A project that also includes files outside `src` sets its own `rootDir`:

  ```json
  {
    "extends": "@nexload-sdk/typescript-config/node.json",
    "include": ["src", "test"],
    "compilerOptions": {
      "noEmit": true,
      "rootDir": "."
    }
  }
  ```

- `base.json` sets no path. Under TypeScript 6, a project that extends it and writes files sets its own `rootDir`.
- TypeScript 6 loads no `@types` package on its own. A project that extends `base.json`, `react.json` or `vite.json` and uses `process` or `node:fs` sets `"types": ["node"]`. `node.json` sets it already.
- Payload looks for `payload.config` upwards from `rootDir`. When it finds none, `payload generate:types` does not end, and a development boot of Payload starts that command. In a test that boots Payload without a config file, set `typescript: { autoGenerate: false }` in the Payload config.

## Compiler Invariants

- Modern module resolution via `Bundler`
- Explicit trust boundaries via `noUncheckedIndexedAccess: true`
- Complete declaration output with maps (`declaration: true`, `declarationMap: true`)
- Strict type-checking rules enabled across all presets
