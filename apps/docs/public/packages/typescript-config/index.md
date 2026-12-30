# Overview & Quick Start

Strict, modern TypeScript configurations for Node.js, React, Next.js, and Vite applications.

**Topic:** overview
**Package:** `@nexload-sdk/typescript-config` v5.9.3
**Canonical page:** https://gecut.github.io/nexload-sdk/packages/typescript-config/
**Package:** `@nexload-sdk/typescript-config`

**Workspace version:** `5.9.3`

Shared TypeScript configurations for the Nexload SDK monorepo

[npm](https://www.npmjs.com/package/@nexload-sdk/typescript-config) · [Source](https://github.com/gecut/nexload-sdk/tree/main/tools/typescript-config)

`@nexload-sdk/typescript-config` provides battle-tested, strict TypeScript configurations for TypeScript 5.5 or later, tested with 5.9.3 and 6.0.3. It eliminates boilerplate and enforces strict type boundaries across libraries, microservices, and web applications.

***

## 10-Second Code Snippet

Extend the target preset directly in your project's `tsconfig.json`:

```json title="tsconfig.json"
{
  "extends": "@nexload-sdk/typescript-config/node.json"
}
```

It compiles `src/**/*.ts` of the project to `dist`. [Paths and TypeScript 6](./guides/#paths-and-typescript-6) says how to include files outside `src`.

***

## Available Presets Catalog

The package ships explicit subpath exports for each runtime archetype:

| Preset Subpath | Target Environment | Key Compiler Options |
|---|---|---|
| `@nexload-sdk/typescript-config/base.json` | Universal base for all TypeScript projects | `target: ES2022`, `moduleResolution: Bundler`, `moduleDetection: force`, `strict: true` |
| `@nexload-sdk/typescript-config/node.json` | Node.js backend services and CLI tools | Extends base, `lib: ["ES2022"]`, `types: ["node"]`, `rootDir: src`, `outDir: dist` |
| `@nexload-sdk/typescript-config/react.json` | Client React libraries and single-page apps | `jsx: react-jsx`, DOM types, declarations only, `rootDir: src`, `outDir: dist` |
| `@nexload-sdk/typescript-config/next.json` | Next.js App Router applications | `jsx: preserve`, `plugins: [{ name: "next" }]`, `noEmit` |
| `@nexload-sdk/typescript-config/vite.json` | Vite frontend applications | `moduleResolution: Bundler`, `jsx: react-jsx`, client DOM types |

***

## Core Guarantees & Strictness Flags

All presets inherit from `base.json` with maximum compiler safety enabled:

* **`moduleDetection: "force"`**: Treats every TypeScript file as a module automatically, preventing ambient global scope pollution without needing empty `export {}` statements.
* **`forceConsistentCasingInFileNames: true`**: Prevents subtle filesystem case-sensitivity crashes between macOS/Windows and Linux CI containers.
* **`noImplicitOverride: true`**: Guarantees that subclass method overrides are explicitly marked with the `override` keyword.
* **`noImplicitReturns: true`**: Ensures all code paths within a function explicitly return a value.
* **`noFallthroughCasesInSwitch: true`**: Catches accidental switch fallthrough bugs during compilation.
* **`noUncheckedIndexedAccess: true`**: Adds `undefined` to the type of an element read by index or key.

***

## Installation & Requirements

```bash
pnpm add -D @nexload-sdk/typescript-config typescript@~6.0.3
```

Requirements: TypeScript 5.5 or later, Node.js `>=22.12.0`.

## Next steps

[Optimization](./optimization/)

[Agent usage](./agents/)
