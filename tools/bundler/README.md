# @nexload-sdk/bundler

Private workspace helper that builds the Nexload SDK packages with `esbuild` and writes their declarations with `tsc`.

## Usage

Call `buildPackage` in the `esbuild.config.mjs` of a package:

```js
import { buildPackage } from "@nexload-sdk/bundler";

await buildPackage({
  entryPoints: ["src/index.ts", "src/payload/index.ts"],
  esbuild: { platform: "neutral" },
});
```

```json
{
  "scripts": {
    "build": "node esbuild.config.mjs"
  }
}
```

## API

### `buildPackage(options)`

| Option | Default | Meaning |
| --- | --- | --- |
| `entryPoints` | required | Source files below `src`. Each one keeps its path in `outdir`. |
| `cwd` | `process.cwd()` | Folder of the package. |
| `outdir` | `"dist"` | Output folder. It is removed first. |
| `esbuild` | `{}` | `esbuild` options that replace the defaults of the main build. |
| `extraBuilds` | `[]` | More `esbuild` builds, run after the main one, for example a browser entry. Each names its own entry, output, platform and externals. |
| `copy` | `{}` | Files to copy: source path to path inside `outdir`. |

It writes ESM only, for `es2022`, with source maps. The promise rejects when bundling, copying or the compiler fails, and the message holds the compiler's diagnostics.

- Code that several entries use goes to a chunk below `internal/`. `esbuild` splits by source file: an entry reaches all that is used of every file it imports. Keep code for the browser in files of its own.
- An entry that starts with `"use client"` keeps the directive. Chunks have none.
- `dependencies` and `peerDependencies` stay external. `devDependencies` are bundled.
- The first line of each file names the package and its version, without a build time. Two builds of one source are byte-identical.
- Declarations come from `tsconfig.json` and the `typescript` that the package itself resolves. They go to `outdir`, also when `tsconfig.json` names another `outDir`.
- Write relative imports in `src` with their extension (`./x.js`, `./folder/index.js`). The compiler copies them into the declarations, and the build rejects one without an extension, because it does not resolve under NodeNext.
